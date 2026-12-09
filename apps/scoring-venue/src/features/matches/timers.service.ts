import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  EXPIRY_RETRY_MS,
  matchDetailKey,
  ROUND_SECONDS_MAX,
  roundTimerKey,
  TIMER_ADJUST_MAX_SECONDS,
} from '../../common/constants';
import { MatchesService } from './matches.service';
import { appendAudit, foldElapsed, newRoundTimer } from './matches.utils';
import type {
  IClock,
  IMatchDetail,
  IRoundTimer,
  ITimerChange,
  ITimerTarget,
  TimerAck,
  TimerCommand,
  TimerEvent,
  TimerRejectCode,
} from './types/matches.types';

// Đồng hồ chính của hiệp (`venue:match:<id>:R:<r>:timer`). Máy trạng thái theo MMA (Docs/core-cham-diem.md mục 6.3):
//   IDLE/PAUSED --timer_start--> RUNNING --timer_pause--> PAUSED --timer_reset--> IDLE
//   RUNNING --hết giờ (hoặc timer_adjust kéo về 0)--> STOPPED; STOPPED không nhận lệnh nào.
// Hết giờ hiệp chưa phải hiệp chính cuối → đồng hồ sang hiệp sau ngay (như _onRoundTimeUp của MMA); hiệp cuối hoặc
// hiệp phụ đứng ở STOPPED chờ bàn tạo hiệp phụ hay kết thúc trận. Bảng điểm chỉ sang hiệp khi bàn duyệt.
// Hết giờ do venue quyết: setTimeout tới mốc, tới mốc kiểm lại trong hàng; khởi động lại thì khôi phục hẹn giờ.
@Injectable()
export class TimersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TimersService.name);
  private expiryTimer: NodeJS.Timeout | undefined;
  private destroyed = false;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly matchesService: MatchesService,
  ) {}

  // Venue khởi động lại giữa lúc đồng hồ chạy: quá hạn thì hết giờ ngay, chưa thì hẹn tiếp. Chạy sau onModuleInit của
  // mọi module (gói ngày đã nạp).
  async onApplicationBootstrap() {
    await this.runExpiryCheck();
  }

  onModuleDestroy() {
    this.destroyed = true;
    clearTimeout(this.expiryTimer);
  }

  // Lệnh đồng hồ từ bàn trọng tài chính, áp vào đồng hồ hiệp `timer_round` của trận đang chấm; `target` phải đúng
  // trận và hiệp đó.
  command(target: ITimerTarget, command: TimerCommand): Promise<TimerAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.detail.status === 'ENDED')
        return { ok: false, code: 'MATCH_ENDED' };
      if (
        target.matchId !== current.matchId ||
        target.round !== current.detail.timer_round
      )
        return { ok: false, code: 'STALE_COMMAND' };
      const now = Date.now();
      // Hẹn giờ hết hiệp có thể chạy trễ vài ms: quá hạn thì chốt hết giờ trước, lệnh áp trên đồng hồ đã dừng.
      const expired = expireIfDue(current.timer, now);
      if (expired)
        await this.saveTimer(current.matchId, expired, current.detail);
      const timer = expired?.timer ?? current.timer;
      const result = applyTimerCommand(timer, command, now);
      const changed = result && !('reject' in result) ? result : null;
      if (changed)
        await this.saveTimer(current.matchId, changed, current.detail);
      if (expired || changed) this.afterTimerWrite(changed?.timer ?? timer);
      return result && 'reject' in result
        ? { ok: false, code: result.reject }
        : { ok: true };
    });
  }

  // Hẹn giờ tới mốc hết hiệp; tới mốc thì kiểm lại trong hàng (TTC có thể vừa cộng giây hay tạm dừng).
  private schedule(timer: IRoundTimer | null) {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
    const deadline = timer ? deadlineOf(timer) : null;
    if (deadline === null) return;
    this.expiryTimer = setTimeout(
      () => void this.runExpiryCheck(),
      Math.max(0, deadline - Date.now()),
    );
  }

  // Kiểm hết giờ trong hàng; Redis lỗi thì thử lại sau EXPIRY_RETRY_MS, để đồng hồ không kẹt RUNNING ở 00:00 khi
  // không ai bấm gì.
  private runExpiryCheck(): Promise<void> {
    return this.matchesService
      .exclusive(() => this.checkExpiry())
      .catch((err: unknown) => {
        this.logger.error(
          `Không chốt được hết giờ, thử lại sau ${EXPIRY_RETRY_MS} ms: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (this.destroyed) return;
        clearTimeout(this.expiryTimer);
        this.expiryTimer = setTimeout(
          () => void this.runExpiryCheck(),
          EXPIRY_RETRY_MS,
        );
      });
  }

  // Đọc trận đang chấm: quá hạn thì ghi hết giờ, chưa thì hẹn lại, không có trận thì huỷ hẹn. Chỉ gọi trong exclusive.
  private async checkExpiry() {
    const current = await this.matchesService.readCurrent();
    if (!current || current.detail.status !== 'LIVE')
      return this.schedule(null);
    const expired = expireIfDue(current.timer, Date.now());
    if (!expired) return this.schedule(current.timer);
    await this.saveTimer(current.matchId, expired, current.detail);
    this.afterTimerWrite(expired.timer);
  }

  // Ghi đồng hồ hiệp và một dòng nhật ký trong một MULTI. Hiệp vừa hết giờ mà còn hiệp chính sau: dựng đồng hồ hiệp
  // sau (giữ thời lượng hiệp vừa xong, không đè nếu đã có) và đặt timer_round, cùng transaction.
  private async saveTimer(
    matchId: number,
    change: ITimerChange,
    detail: IMatchDetail,
  ) {
    const tx = this.redis
      .multi()
      .set(
        roundTimerKey(matchId, change.timer.round),
        JSON.stringify(change.timer),
      );
    appendAudit(tx, matchId, change.message);
    const next = nextTimerRound(change.timer, detail);
    if (next !== null) {
      const timer = newRoundTimer(next, change.timer.mainTimer.durationSeconds);
      tx.set(roundTimerKey(matchId, next), JSON.stringify(timer), {
        NX: true,
      });
      tx.hSet(matchDetailKey(matchId), 'timer_round', String(next));
      appendAudit(tx, matchId, `Đồng hồ sang hiệp ${next}`);
    }
    await tx.exec();
  }

  private afterTimerWrite(timer: IRoundTimer) {
    this.schedule(timer);
    this.matchesService.notify();
  }
}

// ── Hàm thuần: nhận giờ hiện tại `now` (epoch ms của laptop), không đọc Redis, không hẹn giờ ──

/** Kết quả áp lệnh: timer mới + dòng nhật ký, hoặc null nếu lệnh không đổi gì (bấm Tạm dừng khi đã dừng). */
type TimerResult = ITimerChange | null | { reject: TimerRejectCode };

// Đọc lệnh từ sự kiện socket: payload {matchId, round} (+ seconds cho adjust, set_duration). Payload sai (thiếu đích,
// giây không phải số nguyên, quá giới hạn) → null.
export function parseTimerCommand(
  event: TimerEvent,
  payload: unknown,
): { target: ITimerTarget; command: TimerCommand } | null {
  const body = (payload ?? {}) as {
    matchId?: unknown;
    round?: unknown;
    seconds?: unknown;
  };
  if (!isPositiveInt(body.matchId) || !isPositiveInt(body.round)) return null;
  const target = { matchId: body.matchId, round: body.round };
  if (event === 'timer_adjust' || event === 'timer_set_duration') {
    const { seconds } = body;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds)) return null;
    const valid =
      event === 'timer_adjust'
        ? seconds !== 0 && Math.abs(seconds) <= TIMER_ADJUST_MAX_SECONDS
        : seconds >= 1 && seconds <= ROUND_SECONDS_MAX;
    return valid ? { target, command: { type: event, seconds } } : null;
  }
  return { target, command: { type: event } };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

// Số giây còn lại của đồng hồ (có thể âm khi đã quá hạn mà chưa xử lý hết giờ).
export function remainingSeconds(clock: IClock, now: number): number {
  const running =
    clock.lastStartedAt === null ? 0 : (now - clock.lastStartedAt) / 1000;
  return clock.durationSeconds - (clock.accumulated + running);
}

// Mốc hết giờ (epoch ms) khi đang chạy, không chạy thì null.
export function deadlineOf(timer: IRoundTimer): number | null {
  const { mainTimer } = timer;
  if (timer.status !== 'RUNNING' || mainTimer.lastStartedAt === null)
    return null;
  return (
    mainTimer.lastStartedAt +
    (mainTimer.durationSeconds - mainTimer.accumulated) * 1000
  );
}

// Áp một lệnh đồng hồ.
export function applyTimerCommand(
  timer: IRoundTimer,
  command: TimerCommand,
  now: number,
): TimerResult {
  if (timer.status === 'STOPPED') return { reject: 'CLOCK_STOPPED' };
  const label = `hiệp ${timer.round}`;
  switch (command.type) {
    case 'timer_start':
      if (timer.status === 'RUNNING') return null;
      return {
        timer: {
          ...timer,
          status: 'RUNNING',
          mainTimer: { ...timer.mainTimer, lastStartedAt: now },
        },
        message: `${timer.status === 'PAUSED' ? 'Tiếp tục' : 'Bắt đầu'} đồng hồ ${label}`,
      };
    case 'timer_pause':
      if (timer.status !== 'RUNNING') return null;
      return {
        timer: {
          ...timer,
          status: 'PAUSED',
          mainTimer: foldElapsed(timer.mainTimer, now, null),
        },
        message: 'Tạm dừng đồng hồ',
      };
    case 'timer_reset':
      if (timer.status === 'RUNNING') return { reject: 'CLOCK_RUNNING' };
      return {
        timer: {
          ...timer,
          status: 'IDLE',
          mainTimer: { ...timer.mainTimer, accumulated: 0 },
        },
        message: `Đặt lại đồng hồ ${label}`,
      };
    case 'timer_set_duration':
      if (timer.status === 'RUNNING') return { reject: 'CLOCK_RUNNING' };
      return {
        timer: {
          ...timer,
          mainTimer: {
            durationSeconds: command.seconds,
            lastStartedAt: null,
            accumulated: 0,
          },
        },
        message: `Đặt thời lượng ${label}: ${minutesText(command.seconds)}`,
      };
    case 'timer_adjust':
      return adjust(timer, command.seconds, now);
  }
}

// Cộng (+) hoặc trừ (−) giây vào giờ còn lại. Đang chạy mà kéo về 0 → hết giờ như MMA; đang đứng thì dừng ở 0.
function adjust(timer: IRoundTimer, seconds: number, now: number): TimerResult {
  const running = timer.status === 'RUNNING';
  const folded = foldElapsed(timer.mainTimer, now, running ? now : null);
  const accumulated = Math.min(
    folded.accumulated - seconds,
    folded.durationSeconds,
  );
  const message = `Chỉnh đồng hồ ${seconds > 0 ? '+' : '−'}${Math.abs(seconds)} giây`;
  const next = { ...timer, mainTimer: { ...folded, accumulated } };
  if (running && accumulated >= folded.durationSeconds)
    return {
      timer: stopped(next),
      message: `${message}, hết giờ hiệp ${timer.round}`,
    };
  return { timer: next, message };
}

// Hết giờ khi đang chạy và đã quá mốc: STOPPED, còn 0 giây. Chưa tới hạn (hoặc không chạy) → null.
export function expireIfDue(
  timer: IRoundTimer,
  now: number,
): ITimerChange | null {
  const deadline = deadlineOf(timer);
  if (deadline === null || now < deadline) return null;
  return { timer: stopped(timer), message: `Hết giờ hiệp ${timer.round}` };
}

// Đồng hồ vừa chuyển sang STOPPED ở hiệp chính chưa phải cuối → hiệp kế của đồng hồ; hiệp cuối, hiệp phụ → null.
export function nextTimerRound(
  timer: IRoundTimer,
  detail: IMatchDetail,
): number | null {
  return timer.status === 'STOPPED' && timer.round < detail.max_round
    ? timer.round + 1
    : null;
}

function stopped(timer: IRoundTimer): IRoundTimer {
  return {
    ...timer,
    status: 'STOPPED',
    mainTimer: {
      ...timer.mainTimer,
      lastStartedAt: null,
      accumulated: timer.mainTimer.durationSeconds,
    },
  };
}

// 300 → "5:00".
function minutesText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
