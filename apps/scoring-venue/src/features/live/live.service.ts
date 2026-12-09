import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  AUDIT_LIMIT,
  EXPIRY_RETRY_MS,
  matchAuditKey,
  matchDetailKey,
  matchMedicalKey,
  OUTBOX_ERROR_KEY,
  judgeScoreKey,
  OUTBOX_KEY,
  PIN_PENDING_PATTERN,
  roundTimerKey,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import { findPackageMatch } from '../day-package/day-package.mapper';
import { DayPackageStore } from '../day-package/day-package.store';
import {
  applyTimerCommand,
  deadlineOf,
  expireIfDue,
  type ITimerTarget,
  type TimerCommand,
  type TimerRejectCode,
} from './clock';
import {
  auditEntry,
  canOpen,
  detailToHash,
  hashToDetail,
  type IAuditEntry,
  type ILiveView,
  type IMatchDetail,
  type IMatchRecords,
  type IPinPending,
  type IMedical,
  type IRoundTimer,
  newMatchRecords,
  openCommand,
  type OutboxItem,
  toLiveView,
} from './live-state';

// Tình trạng hàng lệnh chờ lên cloud, bàn trọng tài chính hiện thành badge.
export interface IOutboxStatus {
  pending: number;
  error: string | null;
}

// Sự kiện `state` socket phát cho mọi tab: trận đang chấm (null nếu chưa mở), giờ server, tình trạng outbox.
export interface IStateEvent {
  state: ILiveView | null;
  serverNow: number;
  outbox: IOutboxStatus;
}

/** Trả lời (ack) một lệnh socket. STALE_COMMAND: nút nhắm trận hoặc hiệp khác với đồng hồ hiện hành. */
export type CommandAck =
  | { ok: true }
  | {
      ok: false;
      code: TimerRejectCode | 'NO_MATCH_OPEN' | 'STALE_COMMAND';
    };

// Trận đang chấm trên laptop: mở trận, lệnh đồng hồ, hẹn giờ hết hiệp, đọc trạng thái và outbox. Một process duy nhất
// nên mọi lệnh ghi (kể cả hết giờ) xếp hàng tuần tự bằng một promise trong RAM.
@Injectable()
export class LiveService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(LiveService.name);
  private tail: Promise<unknown> = Promise.resolve();
  private expiryTimer: NodeJS.Timeout | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly onlineJudges = new Map<string, number>();
  private destroyed = false;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly dayPackageStore: DayPackageStore,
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

  // Gateway đăng ký để phát `state` sau mỗi lần dữ liệu trận đổi; trả hàm huỷ.
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Mở trận :id. Đang chấm đúng trận này → trả trạng thái cũ, không thêm lệnh. Đang chấm trận khác → 409
  // ANOTHER_MATCH_OPEN. Trận không có trong gói → 404; đã đấu, BYE hoặc chưa đủ hai góc → 409 MATCH_NOT_OPENABLE.
  open(matchId: number, openId: string): Promise<ILiveView> {
    return this.exclusive(async () => {
      const dayPackage = await this.dayPackageStore.get();
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');

      const currentId = await this.dayPackageStore.currentMatchId();
      if (currentId === matchId) {
        const existing = await this.readRecords(matchId);
        if (existing) return this.view(existing);
      } else if (currentId !== null) {
        throw new ConflictException('ANOTHER_MATCH_OPEN');
      }
      if (!canOpen(match)) throw new ConflictException('MATCH_NOT_OPENABLE');

      const records = newMatchRecords(match, new Date());
      const command = openCommand(dayPackage, match, openId);
      // Một transaction: venue chết giữa chừng thì không có trận mở mà thiếu lệnh open, hay ngược lại.
      await this.redis
        .multi()
        .del(matchAuditKey(matchId))
        .hSet(matchDetailKey(matchId), detailToHash(records.detail))
        .set(
          roundTimerKey(matchId, records.detail.timer_round),
          JSON.stringify(records.timer),
        )
        .set(matchMedicalKey(matchId), JSON.stringify(records.medical))
        .lPush(matchAuditKey(matchId), JSON.stringify(records.audit[0]))
        .set(SLOT_MATCH_KEY, String(matchId))
        .rPush(OUTBOX_KEY, JSON.stringify(command))
        .exec();
      this.notify();
      return this.view(records);
    });
  }

  // Lệnh đồng hồ từ bàn trọng tài chính, áp vào đồng hồ hiệp `timer_round` của trận đang chấm; `target` phải đúng
  // trận và hiệp đó.
  command(target: ITimerTarget, command: TimerCommand): Promise<CommandAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      if (
        target.matchId !== current.matchId ||
        target.round !== current.detail.timer_round
      )
        return { ok: false, code: 'STALE_COMMAND' };
      const now = Date.now();
      // Hẹn giờ hết hiệp có thể chạy trễ vài ms: quá hạn thì chốt hết giờ trước, lệnh áp trên đồng hồ đã dừng.
      const expired = expireIfDue(current.timer, now);
      if (expired) await this.saveTimer(current.matchId, expired);
      const timer = expired?.timer ?? current.timer;
      const result = applyTimerCommand(timer, command, now);
      const changed = result && !('reject' in result) ? result : null;
      if (changed) await this.saveTimer(current.matchId, changed);
      if (expired || changed) this.afterTimerWrite(changed?.timer ?? timer);
      return result && 'reject' in result
        ? { ok: false, code: result.reject }
        : { ok: true };
    });
  }

  // Sự kiện `state` hiện tại để phát cho tab.
  async stateEvent(): Promise<IStateEvent> {
    const [current, outbox] = await Promise.all([
      this.readCurrent(),
      this.outboxStatus(),
    ]);
    return {
      state: current && this.view(current),
      serverNow: Date.now(),
      outbox,
    };
  }

  async outboxStatus(): Promise<IOutboxStatus> {
    const [pending, error] = await Promise.all([
      this.redis.lLen(OUTBOX_KEY),
      this.redis.get(OUTBOX_ERROR_KEY),
    ]);
    return { pending, error };
  }

  // Các lệnh đang chờ, đầu hàng trước (xem bằng GET /outbox).
  async outboxItems(): Promise<OutboxItem[]> {
    const items = await this.redis.lRange(OUTBOX_KEY, 0, -1);
    return items.map((item) => JSON.parse(item) as OutboxItem);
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
    return this.exclusive(() => this.checkExpiry()).catch((err: unknown) => {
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
    const current = await this.readCurrent();
    if (!current || current.detail.status !== 'LIVE')
      return this.schedule(null);
    const expired = expireIfDue(current.timer, Date.now());
    if (!expired) return this.schedule(current.timer);
    await this.saveTimer(current.matchId, expired);
    this.afterTimerWrite(expired.timer);
  }

  // Ghi đồng hồ hiệp và một dòng nhật ký trong một MULTI.
  private async saveTimer(
    matchId: number,
    change: { timer: IRoundTimer; message: string },
  ) {
    await this.redis
      .multi()
      .set(
        roundTimerKey(matchId, change.timer.round),
        JSON.stringify(change.timer),
      )
      .lPush(
        matchAuditKey(matchId),
        JSON.stringify(auditEntry(new Date(), change.message)),
      )
      .lTrim(matchAuditKey(matchId), 0, AUDIT_LIMIT - 1)
      .exec();
  }

  private afterTimerWrite(timer: IRoundTimer) {
    this.schedule(timer);
    this.notify();
  }

  /** Báo gateway phát `state` mới (JudgeService gọi sau khi ghi). */
  notify() {
    this.listeners.forEach((listener) => listener());
  }

  // Máy giám định nối / ngắt socket: ghế hiện online / offline trên bàn ngay. Đếm theo judgeId vì một ghế có thể mở
  // hai tab.
  judgeConnected(judgeId: string) {
    this.onlineJudges.set(judgeId, (this.onlineJudges.get(judgeId) ?? 0) + 1);
    this.notify();
  }

  judgeDisconnected(judgeId: string) {
    const left = (this.onlineJudges.get(judgeId) ?? 1) - 1;
    if (left > 0) this.onlineJudges.set(judgeId, left);
    else this.onlineJudges.delete(judgeId);
    this.notify();
  }

  /** Trận đang chấm (đủ các khóa), chưa mở thì null. */
  async readCurrent(): Promise<IMatchRecords | null> {
    const currentId = await this.dayPackageStore.currentMatchId();
    return currentId === null ? null : this.readRecords(currentId);
  }

  private view(records: IMatchRecords): ILiveView {
    return toLiveView(records, new Set(this.onlineJudges.keys()));
  }

  // Đọc đủ các khóa của trận; thiếu detail hoặc đồng hồ hiệp hiện hành → null.
  private async readRecords(matchId: number): Promise<IMatchRecords | null> {
    const detail = hashToDetail(
      await this.redis.hGetAll(matchDetailKey(matchId)),
    );
    if (!detail) return null;
    const [timer, medical, audit, sheets, pending] = await Promise.all([
      this.redis.get(roundTimerKey(matchId, detail.timer_round)),
      this.redis.get(matchMedicalKey(matchId)),
      this.redis.lRange(matchAuditKey(matchId), 0, AUDIT_LIMIT - 1),
      this.readSheets(matchId, detail),
      this.readPending(),
    ]);
    if (timer === null || medical === null) return null;
    // Chỉ venue ghi các khóa này, luôn bằng JSON.stringify của đúng kiểu.
    return {
      matchId,
      detail,
      timer: JSON.parse(timer) as IRoundTimer,
      medical: JSON.parse(medical) as IMedical,
      audit: audit.map((line) => JSON.parse(line) as IAuditEntry),
      sheets,
      pending,
    };
  }

  // Phiếu của các ghế đang ngồi, hiệp 1…current_round; ghế chưa có phiếu ở hiệp nào thì bỏ qua.
  private async readSheets(
    matchId: number,
    detail: IMatchDetail,
  ): Promise<IMatchRecords['sheets']> {
    const sheets: IMatchRecords['sheets'] = {};
    const reads: Promise<void>[] = [];
    for (let round = 1; round <= detail.current_round; round++) {
      sheets[round] = {};
      for (const seat of detail.judges)
        reads.push(
          this.redis
            .hGetAll(judgeScoreKey(matchId, round, seat.judgeId))
            .then((sheet) => {
              if (sheet.submitted) sheets[round][seat.judgeId] = sheet;
            }),
        );
    }
    await Promise.all(reads);
    return sheets;
  }

  // Yêu cầu ghép ghế đang chờ (laptop chỉ một sàn nên không lọc theo sàn), cũ trước.
  private async readPending(): Promise<IPinPending[]> {
    const keys: string[] = [];
    for await (const batch of this.redis.scanIterator({
      MATCH: PIN_PENDING_PATTERN,
    }))
      keys.push(...batch);
    const requests = await Promise.all(
      keys.map(async (key) => {
        const hash = await this.redis.hGetAll(key);
        if (!hash.judgeId) return null;
        return {
          token: key.slice(key.lastIndexOf(':') + 1),
          judgeId: hash.judgeId,
          position: Number(hash.position),
          requestedAt: Number(hash.requestedAt),
        };
      }),
    );
    return requests
      .filter((request) => request !== null)
      .sort((a, b) => a.requestedAt - b.requestedAt);
  }

  /** Chạy task sau khi task trước xong (dù task trước lỗi); mọi lệnh ghi của venue dùng chung hàng này. */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
