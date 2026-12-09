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
  ENDED_MATCHES_KEY,
  judgeScoreKey,
  matchAuditKey,
  matchDetailKey,
  matchMedicalKey,
  matchScoreLiveKey,
  MAX_ROUND,
  OT_ROUND_SECONDS,
  OUTBOX_ERROR_KEY,
  OUTBOX_KEY,
  PIN_PENDING_PATTERN,
  RESULT_DESCRIPTION_MAX_LENGTH,
  RESULT_TYPES,
  roundTimerKey,
  SLOT_MATCH_KEY,
  WIN_CORNERS,
} from '../../common/constants';
import { findPackageMatch } from '../day-package/day-package.mapper';
import { DayPackageStore } from '../day-package/day-package.store';
import {
  appendAudit,
  canOpen,
  detailToHash,
  foldElapsed,
  hashToDetail,
  matchSnapshot,
  newMatchRecords,
  newMedical,
  newRoundTimer,
  openCommand,
  parseLiveRounds,
  toMatchView,
} from './matches.utils';
import type {
  IAuditEntry,
  IMatchDetail,
  IMatchRecords,
  IMatchResult,
  IMatchSnapshot,
  IMatchView,
  IMedical,
  IOutboxFinish,
  IOutboxStatus,
  IPinPending,
  IRoundTimer,
  IScoreLiveRound,
  IStateEvent,
  IVerdict,
  OutboxItem,
  ResultType,
  RoundAck,
  WinCorner,
} from './types/matches.types';

// Trận đang chấm trên laptop: mở trận, hiệp phụ, đặt lại toàn trận, kết quả; đọc đủ các khóa của trận và ghép thành
// màn hình FE, outbox, máy giám định online. Một process duy nhất nên mọi lệnh ghi của feature (mở trận, đồng hồ,
// ghép ghế, phiếu điểm, hết giờ) xếp hàng tuần tự bằng một promise trong RAM (`exclusive`).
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

  // Mở trận :id. Đang chấm đúng trận này → trả trạng thái cũ, không thêm lệnh. Đang chấm dở trận khác → 409
  // ANOTHER_MATCH_OPEN (trận đó đã có kết quả thì được thay). Trận không có trong gói → 404; đã đấu, BYE hoặc chưa đủ
  // hai góc → 409 MATCH_NOT_OPENABLE.
  open(matchId: number, openId: string): Promise<IMatchView> {
    return this.exclusive(async () => {
      const dayPackage = await this.dayPackageStore.get();
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');

      const current = await this.readCurrent();
      if (current?.matchId === matchId) return this.view(current);
      if (current && current.detail.status !== 'ENDED')
        throw new ConflictException('ANOTHER_MATCH_OPEN');
      if (!canOpen(match)) throw new ConflictException('MATCH_NOT_OPENABLE');

      const records = newMatchRecords(match, new Date(), openId);
      const command = openCommand(dayPackage, match, openId);
      // Một transaction: venue chết giữa chừng thì không có trận mở mà thiếu lệnh open, hay ngược lại. Trận từng mở
      // trên laptop thì xoá điểm đã duyệt và đồng hồ các hiệp cũ để lần mở này bắt đầu sạch.
      const tx = this.redis
        .multi()
        .del(matchAuditKey(matchId))
        .del(matchScoreLiveKey(matchId));
      for (let round = 2; round <= match.round_count + 1; round++)
        tx.del(roundTimerKey(matchId, round));
      await tx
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

  // start_ot như on-start-ot.js của MMA: đúng một hiệp phụ (max_round + 1), thời lượng OT_ROUND_SECONDS; bảng điểm
  // và đồng hồ cùng sang hiệp phụ. Trận chưa hòa (matchVerdict trên điểm đã duyệt) mà không có force → hỏi lại.
  // Venue thêm: hiệp chính cuối phải duyệt xong, để không bỏ sót phiếu của hiệp đó.
  startOt(target: number, force: boolean): Promise<RoundAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      if (detail.has_ot) return { ok: false, code: 'OT_ALREADY_USED' };
      if (detail.judges.length === 0) return { ok: false, code: 'NO_JUDGES' };
      if (!current.live[detail.max_round])
        return { ok: false, code: 'ROUNDS_NOT_APPROVED' };
      if (!force) {
        const verdict = matchVerdict(current.live, detail.max_round);
        if (verdict.verdict !== 'DRAW')
          return { ok: false, code: 'OT_CONFIRM_REQUIRED', ...verdict };
      }
      const otRound = detail.max_round + 1;
      const tx = this.redis.multi();
      const paused = pausedTimer(current.timer, Date.now());
      if (paused)
        tx.set(roundTimerKey(matchId, paused.round), JSON.stringify(paused));
      tx.set(
        roundTimerKey(matchId, otRound),
        JSON.stringify(newRoundTimer(otRound, OT_ROUND_SECONDS)),
      ).hSet(matchDetailKey(matchId), {
        current_round: String(otRound),
        timer_round: String(otRound),
        has_ot: 'true',
        ot_round: String(otRound),
      });
      appendAudit(tx, matchId, 'Bắt đầu hiệp phụ (OT)');
      await tx.exec();
      this.notify();
      return { ok: true };
    });
  }

  // reset_all như on-reset-all.js của MMA: đồng hồ về hiệp 1 đủ giờ, xoá phiếu, quỹ y tế đầy, bỏ hiệp phụ; giữ ghế và
  // nhật ký. Venue thêm: chỉ khi chưa duyệt hiệp nào, vì lệnh `round` đã xếp lên cloud không rút lại được.
  resetAll(target: number): Promise<RoundAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      if (Object.keys(current.live).length > 0)
        return { ok: false, code: 'ROUNDS_APPROVED' };
      const dayPackage = await this.dayPackageStore.get();
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      const lastRound = Math.max(detail.current_round, detail.timer_round);
      const tx = this.redis.multi();
      for (let round = 1; round <= lastRound; round++) {
        for (const seat of detail.judges)
          tx.del(judgeScoreKey(matchId, round, seat.judgeId));
        if (round > 1) tx.del(roundTimerKey(matchId, round));
      }
      // Thời lượng hiệp lấy lại từ gói ngày (như initRoundState của MMA); trận đã mất khỏi gói thì giữ thời lượng cũ.
      const seconds =
        match?.round_seconds ?? current.timer.mainTimer.durationSeconds;
      tx.set(
        roundTimerKey(matchId, 1),
        JSON.stringify(newRoundTimer(1, seconds)),
      )
        .set(matchMedicalKey(matchId), JSON.stringify(newMedical()))
        .hSet(matchDetailKey(matchId), {
          current_round: '1',
          timer_round: '1',
          has_ot: 'false',
          ot_round: '',
        });
      appendAudit(tx, matchId, 'Đặt lại toàn trận');
      await tx.exec();
      this.notify();
      return { ok: true };
    });
  }

  // update_match_result như MMA: chốt kết quả, trận sang ENDED (mọi lệnh chấm, đồng hồ bị từ chối), đồng hồ đang
  // chạy thì dừng, xếp lệnh `finish` (FinishMatchDto) vào outbox. Trận vẫn nằm trên sàn để xem kết quả tới khi bàn
  // mở trận khác.
  updateResult(target: number, result: IMatchResult): Promise<RoundAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      const dayPackage = await this.dayPackageStore.get();
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');
      const tx = this.redis.multi();
      const paused = pausedTimer(current.timer, Date.now());
      if (paused)
        tx.set(roundTimerKey(matchId, paused.round), JSON.stringify(paused));
      tx.hSet(matchDetailKey(matchId), {
        status: 'ENDED',
        result: JSON.stringify(result),
      })
        .sAdd(ENDED_MATCHES_KEY, String(matchId))
        .rPush(
          OUTBOX_KEY,
          JSON.stringify(
            finishCommand(
              detail.open_id,
              matchId,
              result,
              matchSnapshot(dayPackage, match),
            ),
          ),
        );
      appendAudit(tx, matchId, resultMessage(result));
      await tx.exec();
      this.notify();
      return { ok: true };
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
    const [timer, medical, audit, sheets, live, pending] = await Promise.all([
      this.redis.get(roundTimerKey(matchId, detail.timer_round)),
      this.redis.get(matchMedicalKey(matchId)),
      this.redis.lRange(matchAuditKey(matchId), 0, AUDIT_LIMIT - 1),
      this.readSheets(matchId, detail),
      this.redis.hGetAll(matchScoreLiveKey(matchId)),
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
      live: parseLiveRounds(live),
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

// ── Hàm thuần: không đọc Redis ──

// tallyVerdict + computeMatchVerdict của MMA (services/Scoring/verdict.js): cộng điểm thắng đã duyệt của từng giám
// định qua hiệp 1…upto, mỗi giám định nghiêng về góc điểm cao hơn; một góc thắng khi được quá nửa số giám định.
export function matchVerdict(
  live: Record<number, IScoreLiveRound>,
  upto: number,
): IVerdict {
  const totals = new Map<string, { red: number; blue: number }>();
  for (let round = 1; round <= upto; round++) {
    for (const [judgeId, entry] of Object.entries(live[round]?.judges ?? {})) {
      const total = totals.get(judgeId) ?? { red: 0, blue: 0 };
      total.red += Number(entry.red_winning_score) || 0;
      total.blue += Number(entry.blue_winning_score) || 0;
      totals.set(judgeId, total);
    }
  }
  let redVotes = 0;
  let blueVotes = 0;
  let drawVotes = 0;
  for (const { red, blue } of totals.values()) {
    if (red > blue) redVotes++;
    else if (blue > red) blueVotes++;
    else drawVotes++;
  }
  const majority = totals.size / 2;
  const verdict =
    redVotes > majority ? 'RED' : blueVotes > majority ? 'BLUE' : 'DRAW';
  return { verdict, redVotes, blueVotes, drawVotes };
}

// Đồng hồ đang chạy → tạm dừng tại `now` (kết thúc trận, sang hiệp phụ); không chạy → null.
function pausedTimer(timer: IRoundTimer, now: number): IRoundTimer | null {
  if (timer.status !== 'RUNNING') return null;
  return {
    ...timer,
    status: 'PAUSED',
    mainTimer: foldElapsed(timer.mainTimer, now, null),
  };
}

// Payload update_match_result, tên trường như MMA: win_corner bắt buộc; result_type, finish_round, finish_time,
// win_method_desc có thể null (thiếu = null), giới hạn như FinishMatchDto của writer. Sai → null.
export function parseMatchResult(payload: unknown): IMatchResult | null {
  const body = (payload ?? {}) as Record<string, unknown>;
  const nullable = <T>(value: unknown, valid: (v: unknown) => v is T) =>
    value === undefined || value === null ? null : valid(value) ? value : false;
  const corner = body.win_corner;
  if (!WIN_CORNERS.includes(corner as WinCorner)) return null;
  const type = nullable(body.result_type, (v): v is ResultType =>
    RESULT_TYPES.includes(v as ResultType),
  );
  const round = nullable(
    body.finish_round,
    (v): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_ROUND,
  );
  const time = nullable(
    body.finish_time,
    (v): v is string => typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v),
  );
  const desc = nullable(
    body.win_method_desc,
    (v): v is string =>
      typeof v === 'string' && v.length <= RESULT_DESCRIPTION_MAX_LENGTH,
  );
  if (type === false || round === false || time === false || desc === false)
    return null;
  return {
    win_corner: corner as WinCorner,
    result_type: type,
    finish_round: round,
    finish_time: time,
    win_method_desc: desc || null,
  };
}

// Lệnh `finish` cho writer (FinishMatchDto).
export function finishCommand(
  openId: string,
  matchId: number,
  result: IMatchResult,
  match: IMatchSnapshot,
): IOutboxFinish {
  return {
    kind: 'finish',
    matchId,
    body: {
      openId,
      winCorner: result.win_corner,
      resultType: result.result_type,
      finishRound: result.finish_round,
      finishTime: result.finish_time,
      description: result.win_method_desc,
      match,
    },
  };
}

// "Kết thúc trận: Đỏ thắng · KO".
function resultMessage(result: IMatchResult): string {
  const corner = result.win_corner === 'RED' ? 'Đỏ' : 'Xanh';
  const type = result.result_type ? ` · ${result.result_type}` : '';
  return `Kết thúc trận: ${corner} thắng${type}`;
}
