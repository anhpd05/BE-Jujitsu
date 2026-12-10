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
  AUTO_BREAK_DELAY_MS,
  EXPIRY_RETRY_MS,
  matchDetailKey,
  matchMedicalKey,
  MEDICAL_CORNERS,
  ROUND_SECONDS_MAX,
  roundTimerKey,
  SUB_CLOCK_ADJUST_MAX_SECONDS,
  TIMER_ADJUST_MAX_SECONDS,
} from '../../common/constants';
import { MatchesService } from './matches.service';
import {
  appendAudit,
  closeBreak,
  foldElapsed,
  newRoundTimer,
  pauseMainTimer,
  resetTakedown,
  stopSubClock,
} from './matches.utils';
import type {
  IBreakTimer,
  IClock,
  IMatchDetail,
  IMedical,
  IMedicalChange,
  IRoundTimer,
  ITimerChange,
  ITimerTarget,
  MedicalCommand,
  MedicalCorner,
  MedicalEvent,
  TimerAck,
  TimerCommand,
  TimerEvent,
  TimerRejectCode,
} from './types/matches.types';

// Đồng hồ chính của hiệp (`venue:match:<id>:R:<r>:timer`). Máy trạng thái theo MMA (Docs/core-cham-diem.md mục 6.3):
//   IDLE/PAUSED --timer_start--> RUNNING --timer_pause--> PAUSED --timer_reset--> IDLE
//   RUNNING --hết giờ (hoặc timer_adjust kéo về 0)--> STOPPED; STOPPED không nhận lệnh đồng hồ chính nào.
// Hết giờ hiệp chưa phải hiệp chính cuối → đồng hồ sang hiệp sau ngay (như _onRoundTimeUp của MMA), nghỉ giữa hiệp của
// hiệp sau tự chạy sau AUTO_BREAK_DELAY_MS; hiệp cuối hoặc hiệp phụ đứng ở STOPPED chờ bàn tạo hiệp phụ hay kết thúc
// trận. Bảng điểm chỉ sang hiệp khi bàn duyệt.
// Đồng hồ phụ cùng khóa hiệp: ném ngã (20 giây, chạy song song đồng hồ chính) và nghỉ giữa hiệp (60 giây). Y tế theo
// trận (`venue:match:<id>:medical`): đỏ, xanh (quỹ cả trận) và cả hai góc; bắt đầu y tế thì dừng đồng hồ chính.
// Hết giờ do venue quyết: một setTimeout tới mốc sớm nhất của đồng hồ chính, ném ngã, nghỉ giữa hiệp; tới mốc kiểm lại
// trong hàng; khởi động lại thì khôi phục hẹn giờ.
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

  // Lệnh đồng hồ chính, ném ngã, nghỉ giữa hiệp từ bàn trọng tài chính, áp vào đồng hồ hiệp `timer_round` của trận
  // đang chấm; `target` phải đúng trận và hiệp đó.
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
      // Hẹn giờ có thể chạy trễ vài ms: quá hạn thì chốt hết giờ trước, lệnh áp trên đồng hồ đã chốt.
      let timer = current.timer;
      let scheduled = await this.settleExpired(
        current.matchId,
        timer,
        current.detail,
        now,
      );
      if (scheduled) {
        // Hiệp vừa hết giờ và đồng hồ đã sang hiệp sau: lệnh nhắm hiệp cũ nên không còn đúng đích.
        if (scheduled.round !== timer.round) {
          this.afterTimerWrite(scheduled);
          return { ok: false, code: 'STALE_COMMAND' };
        }
        timer = scheduled;
      }
      const result = applyTimerCommand(timer, command, now);
      if (result && !('reject' in result))
        scheduled = await this.saveTimer(
          current.matchId,
          result,
          current.detail,
        );
      if (scheduled) this.afterTimerWrite(scheduled);
      return result && 'reject' in result
        ? { ok: false, code: result.reject }
        : { ok: true };
    });
  }

  // Lệnh y tế theo trận. Bắt đầu y tế khi đồng hồ chính đang chạy thì tạm dừng đồng hồ chính trong cùng MULTI (không
  // tự chạy lại khi dừng y tế).
  medicalCommand(matchId: number, command: MedicalCommand): Promise<TimerAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.detail.status === 'ENDED')
        return { ok: false, code: 'MATCH_ENDED' };
      if (matchId !== current.matchId)
        return { ok: false, code: 'STALE_COMMAND' };
      const now = Date.now();
      // Đồng hồ vừa quá hạn thì chốt trước: đồng hồ đã dừng nên lệnh y tế không còn gì để tạm dừng.
      const settled = await this.settleExpired(
        current.matchId,
        current.timer,
        current.detail,
        now,
      );
      let scheduled = settled ?? current.timer;
      const change = applyMedicalCommand(
        current.medical,
        scheduled,
        command,
        now,
      );
      if (change) {
        const tx = this.redis
          .multi()
          .set(matchMedicalKey(matchId), JSON.stringify(change.medical));
        if (change.timer) {
          tx.set(
            roundTimerKey(matchId, change.timer.round),
            JSON.stringify(change.timer),
          );
          scheduled = change.timer;
        }
        appendAudit(tx, matchId, change.message);
        await tx.exec();
      }
      if (settled || change) this.afterTimerWrite(scheduled);
      return { ok: true };
    });
  }

  // Hẹn giờ tới mốc sớm nhất (hết hiệp, hết takedown, hết nghỉ); tới mốc thì kiểm lại trong hàng (TTC có thể vừa cộng
  // giây hay tạm dừng).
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
    const settled = await this.settleExpired(
      current.matchId,
      current.timer,
      current.detail,
      Date.now(),
    );
    if (settled) this.afterTimerWrite(settled);
    else this.schedule(current.timer);
  }

  // Chốt lần lượt mọi mốc đã qua (venue tắt qua cả hết hiệp lẫn hết nghỉ tự chạy của hiệp kế) trước khi phát state,
  // để tab không thấy nghỉ đã hết còn chạy ở 00:00. Trả đồng hồ hiện hành sau lần chốt cuối; không có gì quá hạn → null.
  private async settleExpired(
    matchId: number,
    timer: IRoundTimer,
    detail: IMatchDetail,
    now: number,
  ): Promise<IRoundTimer | null> {
    let latest: IRoundTimer | null = null;
    let expired = expireIfDue(timer, now);
    while (expired) {
      const saved = await this.saveTimer(matchId, expired, detail);
      latest = saved;
      expired = expireIfDue(saved, now);
    }
    return latest;
  }

  // Ghi đồng hồ hiệp và một dòng nhật ký trong một MULTI; trả đồng hồ hiện hành để hẹn giờ. Đồng hồ chính vừa hết giờ
  // mà còn hiệp chính sau: dựng đồng hồ hiệp sau (giữ thời lượng hiệp vừa xong; đã có thì giữ nguyên), bật nghỉ giữa
  // hiệp tự chạy sau AUTO_BREAK_DELAY_MS và đặt timer_round, cùng transaction.
  private async saveTimer(
    matchId: number,
    change: ITimerChange,
    detail: IMatchDetail,
  ): Promise<IRoundTimer> {
    const tx = this.redis
      .multi()
      .set(
        roundTimerKey(matchId, change.timer.round),
        JSON.stringify(change.timer),
      );
    appendAudit(tx, matchId, change.message);
    const next =
      change.roundEndedAt === undefined
        ? null
        : nextTimerRound(change.timer, detail);
    if (next === null || change.roundEndedAt === undefined) {
      await tx.exec();
      return change.timer;
    }
    const existing = await this.matchesService.readRoundTimer(matchId, next);
    const nextTimer = withAutoBreak(
      existing ?? newRoundTimer(next, change.timer.mainTimer.durationSeconds),
      change.roundEndedAt + AUTO_BREAK_DELAY_MS,
    );
    tx.set(roundTimerKey(matchId, next), JSON.stringify(nextTimer));
    tx.hSet(matchDetailKey(matchId), 'timer_round', String(next));
    appendAudit(
      tx,
      matchId,
      `Đồng hồ sang hiệp ${next}, nghỉ giữa hiệp tự chạy sau ${AUTO_BREAK_DELAY_MS / 1000} giây`,
    );
    await tx.exec();
    return nextTimer;
  }

  private afterTimerWrite(timer: IRoundTimer) {
    this.schedule(timer);
    this.matchesService.notify();
  }
}

// ── Hàm thuần: nhận giờ hiện tại `now` (epoch ms của laptop), không đọc Redis, không hẹn giờ ──

/** Kết quả áp lệnh: timer mới + dòng nhật ký, hoặc null nếu lệnh không đổi gì (bấm Tạm dừng khi đã dừng). */
type TimerResult = ITimerChange | null | { reject: TimerRejectCode };

// Đọc lệnh từ sự kiện socket: payload {matchId, round} (+ seconds cho adjust, set_duration, break_adjust). Payload sai
// (thiếu đích, giây không phải số nguyên, quá giới hạn) → null.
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
  if (
    event === 'timer_adjust' ||
    event === 'timer_set_duration' ||
    event === 'break_adjust'
  ) {
    const { seconds } = body;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds)) return null;
    const valid =
      event === 'timer_set_duration'
        ? seconds >= 1 && seconds <= ROUND_SECONDS_MAX
        : seconds !== 0 &&
          Math.abs(seconds) <=
            (event === 'timer_adjust'
              ? TIMER_ADJUST_MAX_SECONDS
              : SUB_CLOCK_ADJUST_MAX_SECONDS);
    return valid ? { target, command: { type: event, seconds } } : null;
  }
  return { target, command: { type: event } };
}

// Đọc lệnh y tế: payload {matchId, corner} (+ seconds cho adjust, chỉ đỏ hoặc xanh). Sai → null; matchId do gateway
// kiểm.
export function parseMedicalCommand(
  event: MedicalEvent,
  payload: unknown,
): MedicalCommand | null {
  const body = (payload ?? {}) as { corner?: unknown; seconds?: unknown };
  const corner = MEDICAL_CORNERS.find((name) => name === body.corner);
  if (!corner) return null;
  if (event !== 'medical_adjust') return { type: event, corner };
  const { seconds } = body;
  if (
    corner === 'both' ||
    typeof seconds !== 'number' ||
    !Number.isInteger(seconds) ||
    seconds === 0 ||
    Math.abs(seconds) > SUB_CLOCK_ADJUST_MAX_SECONDS
  )
    return null;
  return { type: event, corner, seconds };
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

// Mốc hết giờ (epoch ms) sớm nhất trong đồng hồ chính (đang chạy), ném ngã (đang chạy), nghỉ giữa hiệp (đang chạy, kể
// cả mốc bắt đầu ở tương lai); không đồng hồ nào chạy thì null. Y tế không hẹn giờ (như MMA).
export function deadlineOf(timer: IRoundTimer): number | null {
  const deadlines = [
    mainDeadlineOf(timer),
    takedownDeadlineOf(timer),
    breakDeadlineOf(timer),
  ].filter((deadline) => deadline !== null);
  return deadlines.length === 0 ? null : Math.min(...deadlines);
}

function mainDeadlineOf(timer: IRoundTimer): number | null {
  const { mainTimer } = timer;
  if (timer.status !== 'RUNNING' || mainTimer.lastStartedAt === null)
    return null;
  return (
    mainTimer.lastStartedAt +
    (mainTimer.durationSeconds - mainTimer.accumulated) * 1000
  );
}

function takedownDeadlineOf(timer: IRoundTimer): number | null {
  const { takedown } = timer;
  if (!takedown.isRunning || takedown.lastStartedAt === null) return null;
  return (
    takedown.lastStartedAt +
    (takedown.durationSeconds - takedown.accumulated) * 1000
  );
}

function breakDeadlineOf(timer: IRoundTimer): number | null {
  const { breakTimer } = timer;
  if (!breakTimer.isRunning || breakTimer.lastStartedAt === null) return null;
  return breakTimer.lastStartedAt + breakTimer.durationSeconds * 1000;
}

// Áp một lệnh đồng hồ chính, ném ngã hoặc nghỉ giữa hiệp.
export function applyTimerCommand(
  timer: IRoundTimer,
  command: TimerCommand,
  now: number,
): TimerResult {
  // Hiệp đã hết giờ: đồng hồ chính và takedown mới không nhận; dừng, đặt lại, đóng nghỉ vẫn được để popup không treo.
  if (
    timer.status === 'STOPPED' &&
    (command.type.startsWith('timer_') || command.type === 'takedown_start')
  )
    return { reject: 'CLOCK_STOPPED' };
  const label = `hiệp ${timer.round}`;
  switch (command.type) {
    case 'timer_start': {
      if (timer.status === 'RUNNING') return null;
      // Bắt đầu đồng hồ chính thì nghỉ giữa hiệp đang chạy hoặc đang hiện bị tắt (như MMA).
      const { breakTimer } = timer;
      const closesBreak = breakTimer.isRunning || breakTimer.visible;
      return {
        timer: {
          ...timer,
          status: 'RUNNING',
          mainTimer: { ...timer.mainTimer, lastStartedAt: now },
          breakTimer: closesBreak ? closeBreak(breakTimer) : breakTimer,
        },
        message: `${timer.status === 'PAUSED' ? 'Tiếp tục' : 'Bắt đầu'} đồng hồ ${label}${closesBreak ? ', tắt nghỉ giữa hiệp' : ''}`,
      };
    }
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
    case 'takedown_start':
      // Luôn đếm lại từ 0 (như MMA), không dừng đồng hồ chính.
      return {
        timer: {
          ...timer,
          takedown: {
            ...timer.takedown,
            accumulated: 0,
            lastStartedAt: now,
            isRunning: true,
          },
        },
        message: `Bắt đầu takedown ${timer.takedown.durationSeconds} giây`,
      };
    case 'takedown_stop':
      if (!timer.takedown.isRunning) return null;
      return {
        timer: { ...timer, takedown: stopSubClock(timer.takedown, now) },
        message: 'Dừng takedown',
      };
    case 'takedown_reset': {
      const { takedown } = timer;
      if (!takedown.isRunning && takedown.accumulated === 0) return null;
      return {
        timer: { ...timer, takedown: resetTakedown(takedown) },
        message: 'Đặt lại takedown',
      };
    }
    case 'break_start':
      // Venue chặn cả phía máy chủ (MMA chỉ khóa nút ở FE): đồng hồ chính đang chạy thì không nghỉ.
      if (timer.status === 'RUNNING') return { reject: 'CLOCK_RUNNING' };
      return {
        timer: {
          ...timer,
          breakTimer: {
            ...timer.breakTimer,
            isRunning: true,
            lastStartedAt: now,
            visible: true,
            frozenRemaining: null,
          },
        },
        message: `Bắt đầu nghỉ giữa hiệp ${timer.breakTimer.durationSeconds} giây`,
      };
    case 'break_stop':
      // Dừng thật nhưng giữ popup, đứng ở số giây còn lại lúc bấm.
      if (!timer.breakTimer.isRunning) return null;
      return {
        timer: {
          ...timer,
          breakTimer: {
            ...timer.breakTimer,
            isRunning: false,
            lastStartedAt: null,
            frozenRemaining: breakRemainingSeconds(timer.breakTimer, now),
          },
        },
        message: 'Dừng nghỉ giữa hiệp',
      };
    case 'break_close':
      // Chỉ đóng popup, không dừng đếm (như MMA).
      if (!timer.breakTimer.visible) return null;
      return {
        timer: {
          ...timer,
          breakTimer: {
            ...timer.breakTimer,
            visible: false,
            frozenRemaining: null,
          },
        },
        message: 'Đóng nghỉ giữa hiệp',
      };
    case 'break_adjust': {
      const { breakTimer } = timer;
      const durationSeconds = Math.max(
        0,
        breakTimer.durationSeconds + command.seconds,
      );
      // Đang chạy: mốc hết giờ = lastStartedAt + durationSeconds tự dời theo. Đang đứng số: số đứng dời cùng.
      const frozenRemaining =
        breakTimer.frozenRemaining === null
          ? null
          : Math.min(
              durationSeconds,
              Math.max(0, breakTimer.frozenRemaining + command.seconds),
            );
      return {
        timer: {
          ...timer,
          breakTimer: { ...breakTimer, durationSeconds, frozenRemaining },
        },
        message: `Chỉnh nghỉ giữa hiệp ${command.seconds > 0 ? '+' : '−'}${Math.abs(command.seconds)} giây (còn ${durationSeconds} giây)`,
      };
    }
  }
}

// Áp một lệnh y tế lên khối y tế; `timer` là đồng hồ hiệp hiện hành để tạm dừng khi bắt đầu. Không đổi gì → null.
export function applyMedicalCommand(
  medical: IMedical,
  timer: IRoundTimer,
  command: MedicalCommand,
  now: number,
): IMedicalChange | null {
  const label = medicalLabel(command.corner);
  switch (command.type) {
    case 'medical_start': {
      // Khối đang chạy thì lệnh trùng (bấm lại, Tablet gửi trễ) không đổi gì, kể cả không dừng đồng hồ chính mà bàn
      // vừa cho chạy lại (như MMA: trả nguyên cả hai trước khi xét tạm dừng).
      const started = startMedical(medical, command.corner, now);
      if (!started) return null;
      const paused = pauseMainTimer(timer, now);
      return {
        medical: started,
        timer: paused,
        message: `Y tế ${label}: bắt đầu${paused ? `, dừng đồng hồ hiệp ${timer.round}` : ''}`,
      };
    }
    case 'medical_stop': {
      const stoppedMedical = stopMedical(medical, command.corner, now);
      if (!stoppedMedical) return null;
      return {
        medical: stoppedMedical,
        timer: null,
        message: `Y tế ${label}: dừng`,
      };
    }
    case 'medical_adjust': {
      const key = command.corner === 'red' ? 'medicalRed' : 'medicalBlue';
      const durationSeconds = Math.max(
        0,
        medical[key].durationSeconds + command.seconds,
      );
      return {
        medical: { ...medical, [key]: { ...medical[key], durationSeconds } },
        timer: null,
        message: `Y tế ${label}: chỉnh ${command.seconds > 0 ? '+' : '−'}${Math.abs(command.seconds)} giây (quỹ ${durationSeconds} giây)`,
      };
    }
  }
}

// Chạy một khối y tế (như applyMedicalStart của MMA). Khối đang chạy thì không đổi (null). Cả hai góc không cộng dồn:
// mỗi lần bắt đầu đếm lại từ đầu.
function startMedical(
  medical: IMedical,
  corner: MedicalCorner,
  now: number,
): IMedical | null {
  const key =
    corner === 'both'
      ? 'medicalBoth'
      : corner === 'red'
        ? 'medicalRed'
        : 'medicalBlue';
  if (medical[key].isRunning) return null;
  return {
    ...medical,
    [key]: { ...medical[key], lastStartedAt: now, isRunning: true },
  };
}

// Dừng một khối y tế: đỏ, xanh gấp thời gian vào accumulated, cả hai chỉ dừng. Không chạy → null.
function stopMedical(
  medical: IMedical,
  corner: MedicalCorner,
  now: number,
): IMedical | null {
  if (corner === 'both') {
    if (!medical.medicalBoth.isRunning) return null;
    return {
      ...medical,
      medicalBoth: {
        ...medical.medicalBoth,
        lastStartedAt: null,
        isRunning: false,
      },
    };
  }
  const key = corner === 'red' ? 'medicalRed' : 'medicalBlue';
  if (!medical[key].isRunning) return null;
  return { ...medical, [key]: stopSubClock(medical[key], now) };
}

function medicalLabel(corner: MedicalCorner): string {
  if (corner === 'both') return 'cả hai góc';
  return corner === 'red' ? 'góc Đỏ' : 'góc Xanh';
}

// Giây còn lại của nghỉ giữa hiệp tại `now`, nằm trong [0, durationSeconds]; chưa tới mốc bắt đầu (5 giây chờ) thì
// còn nguyên durationSeconds.
function breakRemainingSeconds(breakTimer: IBreakTimer, now: number): number {
  const elapsed =
    breakTimer.lastStartedAt === null
      ? 0
      : Math.max(0, (now - breakTimer.lastStartedAt) / 1000);
  return Math.max(0, breakTimer.durationSeconds - elapsed);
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
      roundEndedAt: now,
    };
  return { timer: next, message };
}

// Chốt những đồng hồ đã quá mốc. Đồng hồ chính hết giờ: STOPPED, còn 0 giây, ném ngã về 0 (và `roundEndedAt` để
// dựng nghỉ giữa hiệp kế). Chưa thì xét ném ngã (về 0, đóng popup) và nghỉ giữa hiệp (dừng, đóng popup; đồng hồ chính
// giữ nguyên). Chưa có gì tới hạn → null.
export function expireIfDue(
  timer: IRoundTimer,
  now: number,
): ITimerChange | null {
  const mainDeadline = mainDeadlineOf(timer);
  const takedownDeadline = takedownDeadlineOf(timer);
  if (mainDeadline !== null && now >= mainDeadline) {
    // Takedown hết trước khi hết hiệp (laptop ngủ qua cả hai mốc) vẫn ghi nhật ký riêng.
    const takedownFirst =
      takedownDeadline !== null && takedownDeadline <= mainDeadline;
    return {
      timer: stopped(timer),
      message: takedownFirst
        ? `Hết ${timer.takedown.durationSeconds} giây takedown, hết giờ hiệp ${timer.round}`
        : `Hết giờ hiệp ${timer.round}`,
      roundEndedAt: mainDeadline,
    };
  }
  let next = timer;
  const messages: string[] = [];
  if (takedownDeadline !== null && now >= takedownDeadline) {
    next = { ...next, takedown: resetTakedown(next.takedown) };
    messages.push(`Hết ${timer.takedown.durationSeconds} giây takedown`);
  }
  const breakDeadline = breakDeadlineOf(timer);
  if (breakDeadline !== null && now >= breakDeadline) {
    next = { ...next, breakTimer: closeBreak(next.breakTimer) };
    messages.push('Hết giờ nghỉ');
  }
  return messages.length === 0
    ? null
    : { timer: next, message: messages.join(', ') };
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

// Nghỉ giữa hiệp tự chạy từ `startAt` (có thể ở tương lai), popup hiện ngay khi tới mốc.
export function withAutoBreak(
  timer: IRoundTimer,
  startAt: number,
): IRoundTimer {
  return {
    ...timer,
    breakTimer: {
      ...timer.breakTimer,
      isRunning: true,
      lastStartedAt: startAt,
      visible: true,
      frozenRemaining: null,
    },
  };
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
    // Hết hiệp thì ném ngã của hiệp đó về 0.
    takedown: resetTakedown(timer.takedown),
  };
}

// 300 → "5:00".
function minutesText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
