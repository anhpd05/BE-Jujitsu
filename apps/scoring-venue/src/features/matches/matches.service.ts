import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  AUDIT_LIMIT,
  judgeScoreKey,
  matchAuditKey,
  matchDetailKey,
  matchMedicalKey,
  OUTBOX_ERROR_KEY,
  OUTBOX_KEY,
  PIN_PENDING_PATTERN,
  roundTimerKey,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import { findPackageMatch } from '../day-package/day-package.mapper';
import { DayPackageStore } from '../day-package/day-package.store';
import {
  canOpen,
  detailToHash,
  hashToDetail,
  newMatchRecords,
  openCommand,
  toMatchView,
} from './matches.utils';
import type {
  IAuditEntry,
  IMatchDetail,
  IMatchRecords,
  IMatchView,
  IMedical,
  IOutboxStatus,
  IPinPending,
  IRoundTimer,
  IStateEvent,
  OutboxItem,
} from './types/matches.types';

// Trận đang chấm trên laptop: mở trận, đọc đủ các khóa của trận và ghép thành màn hình FE, outbox, máy giám định
// online. Một process duy nhất nên mọi lệnh ghi của feature (mở trận, đồng hồ, ghép ghế, phiếu điểm, hết giờ) xếp
// hàng tuần tự bằng một promise trong RAM (`exclusive`).
@Injectable()
export class MatchesService {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly onlineJudges = new Map<string, number>();

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly dayPackageStore: DayPackageStore,
  ) {}

  // Gateway đăng ký để phát `state` sau mỗi lần dữ liệu trận đổi; trả hàm huỷ.
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Báo gateway phát `state` mới (các service gọi sau khi ghi). */
  notify() {
    this.listeners.forEach((listener) => listener());
  }

  // Mở trận :id. Đang chấm đúng trận này → trả trạng thái cũ, không thêm lệnh. Đang chấm trận khác → 409
  // ANOTHER_MATCH_OPEN. Trận không có trong gói → 404; đã đấu, BYE hoặc chưa đủ hai góc → 409 MATCH_NOT_OPENABLE.
  open(matchId: number, openId: string): Promise<IMatchView> {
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

  /** Chạy task sau khi task trước xong (dù task trước lỗi); mọi lệnh ghi của venue dùng chung hàng này. */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private view(records: IMatchRecords): IMatchView {
    return toMatchView(records, new Set(this.onlineJudges.keys()));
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
}
