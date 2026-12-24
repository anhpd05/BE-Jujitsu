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
import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import {
  AUDIT_LIMIT,
  ENDED_MATCHES_KEY,
  judgeScoreKey,
  judgeSessionKey,
  matchAuditKey,
  matchDetailKey,
  matchKeysPattern,
  matchMedicalKey,
  matchScoreLiveKey,
  MAX_ROUND,
  OT_ROUND_SECONDS,
  OUTBOX_ERROR_KEY,
  OUTBOX_KEY,
  OUTBOX_WARNING_KEY,
  PIN_PENDING_PATTERN,
  RESULT_DESCRIPTION_MAX_LENGTH,
  RESULT_TYPES,
  roundTimerKey,
  SEATS_CARRY_KEY,
  SLOT_MATCH_KEY,
  WIN_CORNERS,
} from '../../common/constants';
import {
  findNextPackageMatch,
  findPackageMatch,
  toVenueContext,
} from '../day-package/day-package.mapper';
import { DayPackageStore } from '../day-package/day-package.store';
import type { IVenueContext } from '../day-package/venue-dto.types';
import {
  abortCommand,
  appendAudit,
  canOpen,
  defaultSheet,
  detailToHash,
  hashToDetail,
  judgeIdPrefix,
  matchSnapshot,
  newMatchRecords,
  newMedical,
  newRoundTimer,
  openCommand,
  parseLiveRounds,
  parseMedical,
  parseRoundTimer,
  settleRoundTimer,
  stopAllMedical,
  toMatchView,
} from './matches.utils';
import type {
  IAuditEntry,
  IJudgeSeat,
  IMatchDetail,
  IMatchRecords,
  IMatchResult,
  IMatchSnapshot,
  IMatchView,
  IOutboxFinish,
  IOutboxStatus,
  IPinPending,
  IRoundTimer,
  IScoreLiveRound,
  IStateEvent,
  IVerdict,
  NextMatchAck,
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
  // Đang có một lần "Tải lịch" chạy (kéo mất tới 8 giây): lần bấm thứ hai bị từ chối thay vì chạy chồng.
  private switching = false;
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
  // hai góc → 409 MATCH_NOT_OPENABLE. Ghế còn phiên của trận vừa xong trên sàn, hoặc của lần rời sàn trước (ghế chờ),
  // đi theo sang trận này.
  open(matchId: number, openId: string): Promise<IMatchView> {
    return this.exclusive(async () => {
      const dayPackage = await this.dayPackageStore.dayOf(matchId);
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');

      const current = await this.readCurrent();
      if (current?.matchId === matchId) return this.view(current);
      if (current && current.detail.status !== 'ENDED')
        throw new ConflictException('ANOTHER_MATCH_OPEN');
      if (!canOpen(match)) throw new ConflictException('MATCH_NOT_OPENABLE');

      const seats = await this.liveSeats(
        current ? current.detail.judges : await this.carriedSeats(),
      );
      // Ghi dữ liệu trận mới vào Redis, xếp lệnh open lên outbox để competition chuyển sang FIGHTING, phát `state` mới.
      const records = await this.writeOpenedMatch(
        dayPackage,
        match,
        openId,
        seats,
      );
      this.notify(); // phát `state` mới cho gateway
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
      // Rời hiệp: đồng hồ chính tạm dừng, ném ngã về 0, nghỉ giữa hiệp đóng; y tế giữ nguyên.
      tx.set(
        roundTimerKey(matchId, current.timer.round),
        JSON.stringify(settleRoundTimer(current.timer, Date.now())),
      );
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
      const dayPackage = await this.dayPackageStore.dayOf(matchId);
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

  // update_match_result như MMA: chốt kết quả, trận sang ENDED (mọi lệnh chấm, đồng hồ bị từ chối), mọi đồng hồ đang
  // chạy (chính, ném ngã, nghỉ, y tế) dừng, xếp lệnh `finish` (FinishMatchDto) vào outbox. Trận vẫn nằm trên sàn để
  // xem kết quả tới khi bàn gọi `next_match` hoặc mở trận khác.
  updateResult(target: number, result: IMatchResult): Promise<RoundAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      // kiểm tra xem có trận mở , nếu k thì NO_MATCH_OPEN
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        // đúng trân màn hình iện
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      //trận chưa kết thúc thì mới update kết quả
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      // ktra xem trận có gói trong ngày k, nếu k thì 404
      const dayPackage = await this.dayPackageStore.dayOf(matchId);
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');
      const now = Date.now();
      const tx = this.redis.multi();
      // Dừng mọi đồng hồ để màn chiếu không treo popup: đồng hồ chính tạm dừng, ném ngã về 0, nghỉ giữa hiệp đóng, y
      // tế đang chạy thì dừng.
      tx.set(
        roundTimerKey(matchId, current.timer.round),
        JSON.stringify(settleRoundTimer(current.timer, now)),
      );
      const medical = stopAllMedical(current.medical, now);
      if (medical) tx.set(matchMedicalKey(matchId), JSON.stringify(medical));
      // Ghi kết quả trận, xếp lệnh finish lên outbox để competition chuyển sang ENDED, phát `state` mới.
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
      this.notify(); // phát `state` mới cho gateway
      return { ok: true };
    });
  }

  // next_match như end_match của MMA: trận hiện tại đã có kết quả thì mở trận kế của sàn (SCHEDULED đầu tiên đứng sau,
  // đủ hai góc). Hết trận → next null, sàn giữ trận cũ. Ghế có phiên còn hạn chép sang trận mới (phiên ghế đổi
  // matchId, giữ hạn cũ; phiếu hiệp 1 tạo sẵn) nên giám định chấm tiếp không phải ghép lại; ghế đã hết phiên không
  // chép (phải ghép PIN lại).
  nextMatch(target: number): Promise<NextMatchAck> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      if (current.detail.status !== 'ENDED')
        return { ok: false, code: 'MATCH_NOT_ENDED' };
      const dayPackage = await this.dayPackageStore.dayOf(target);
      const next = dayPackage && findNextPackageMatch(dayPackage, target);
      if (!dayPackage || !next) return { ok: true, next: null };
      const seats = await this.liveSeats(current.detail.judges);
      await this.writeOpenedMatch(
        dayPackage,
        next,
        `next-${target}-${Date.now()}`,
        seats,
      );
      this.notify();
      return { ok: true, next: next.id };
    });
  }

  // Bàn rời sàn: trận đang mở (LIVE) chưa duyệt hiệp nào thì bỏ khỏi venue để mở trận khác (sàn, ngày khác) và quay
  // lại sau. Xóa mọi khóa của trận (phiếu chưa duyệt, đồng hồ, y tế, nhật ký), bỏ con trỏ sàn, giữ ghế còn phiên ở
  // SEATS_CARRY_KEY cho trận mở kế, xếp lệnh abort để competition trả trận về SCHEDULED. Đã duyệt hiệp thì phiếu đã
  // xếp lên cloud, không rút lại được → MATCH_HAS_APPROVED_ROUNDS.
  leave(matchId: number): Promise<{ matchId: number }> {
    return this.exclusive(async () => {
      const current = await this.readCurrent();
      if (!current) throw new ConflictException('NO_MATCH_OPEN');
      if (current.matchId !== matchId)
        throw new ConflictException('STALE_COMMAND');
      const { detail } = current;
      if (detail.status === 'ENDED') throw new ConflictException('MATCH_ENDED');
      if (Object.keys(current.live).length > 0)
        throw new ConflictException('MATCH_HAS_APPROVED_ROUNDS');
      const seats = await this.liveSeats(detail.judges);
      const keys: string[] = [];
      for await (const batch of this.redis.scanIterator({
        MATCH: matchKeysPattern(matchId),
      }))
        keys.push(...batch);
      const tx = this.redis.multi();
      for (const key of keys) tx.del(key);
      tx.del(SLOT_MATCH_KEY)
        .set(SEATS_CARRY_KEY, JSON.stringify(seats))
        .rPush(
          OUTBOX_KEY,
          JSON.stringify(abortCommand(detail.open_id, matchId)),
        );
      await tx.exec();
      this.notify();
      return { matchId };
    });
  }

  // Bàn chọn giải (nút "Tải lịch"): kéo lịch mọi ngày rồi ghi đè lịch đang giữ. Từ chối khi đang có lần kéo khác
  // (EVENT_SWITCH_IN_PROGRESS) hoặc còn trận LIVE (ANOTHER_MATCH_OPEN). Hàng lên cloud (còn lệnh hay đang dừng) không
  // chặn: mỗi lệnh tự mang matchId, openId và thông tin trận, gửi tiếp độc lập với lịch đang giữ; trận đã chốt trên
  // laptop vẫn hiện đã đấu theo venue:match:ended dù lịch cloud chưa có kết quả. Kiểm trước để báo nhanh; kéo NGOÀI hàng ghi (gọi mạng,
  // không chặn đồng hồ, giám định); kiểm lại rồi ghi trong hàng, một MULTI. Đổi sang giải khác: bỏ trận đã xong còn
  // trên sàn và ghế chờ (judgeId gắn với giải cũ, giám định ghép PIN lại); tải lại cùng giải thì giữ cả hai.
  async switchEvent(eventId: number): Promise<IVenueContext> {
    if (this.switching) throw new ConflictException('EVENT_SWITCH_IN_PROGRESS');
    this.switching = true;
    try {
      await this.exclusive(() => this.assertCanSwitch());
      const eventPackage = await this.dayPackageStore.pullEvent(eventId);
      await this.exclusive(async () => {
        const current = await this.assertCanSwitch();
        const sameEvent = (await this.dayPackageStore.eventId()) === eventId;
        const tx = this.redis.multi();
        this.dayPackageStore.addSave(tx, eventPackage);
        if (!sameEvent) {
          if (current) tx.del(SLOT_MATCH_KEY);
          tx.del(SEATS_CARRY_KEY);
        }
        await tx.exec();
      });
      this.dayPackageStore.logSaved(eventPackage);
      this.notify();
      return toVenueContext(eventPackage);
    } finally {
      this.switching = false;
    }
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
    const [pending, error, warning] = await Promise.all([
      this.redis.lLen(OUTBOX_KEY),
      this.redis.get(OUTBOX_ERROR_KEY),
      this.redis.get(OUTBOX_WARNING_KEY),
    ]);
    return { pending, error, warning };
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

  /** Đồng hồ của hiệp `round` (không nhất thiết hiệp hiện hành), chưa có thì null. */
  async readRoundTimer(
    matchId: number,
    round: number,
  ): Promise<IRoundTimer | null> {
    const stored = await this.redis.get(roundTimerKey(matchId, round));
    return stored === null ? null : parseRoundTimer(stored);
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

  // Đổi giải được không: trận trên sàn còn LIVE → 409 ANOTHER_MATCH_OPEN. Trả trận đã có kết quả còn trên sàn (null nếu
  // không có).
  private async assertCanSwitch(): Promise<IMatchRecords | null> {
    const current = await this.readCurrent();
    if (current && current.detail.status !== 'ENDED')
      throw new ConflictException('ANOTHER_MATCH_OPEN');
    return current;
  }

  // Ghế còn phiên (phiên ghế chưa hết hạn, chưa bị gỡ) trong `seats`.
  private async liveSeats(seats: IJudgeSeat[]): Promise<IJudgeSeat[]> {
    const sessions = await Promise.all(
      seats.map((seat) => this.redis.hGetAll(judgeSessionKey(seat.judgeId))),
    );
    return seats.filter(
      (seat, index) => sessions[index].judgeId === seat.judgeId,
    );
  }

  // Ghế chờ từ lần rời sàn trước (SEATS_CARRY_KEY); không có thì [].
  private async carriedSeats(): Promise<IJudgeSeat[]> {
    const stored = await this.redis.get(SEATS_CARRY_KEY);
    // Chỉ venue ghi khóa này, luôn là JSON.stringify(IJudgeSeat[]).
    return stored === null ? [] : (JSON.parse(stored) as IJudgeSeat[]);
  }

  // Ghi mọi khóa của lần mở trận trong một MULTI: venue chết giữa chừng thì không có trận mở mà thiếu lệnh open, hay
  // ngược lại. Trận từng mở trên laptop thì xoá điểm đã duyệt và đồng hồ các hiệp cũ để lần mở này bắt đầu sạch.
  // `seats`: ghế còn phiên chép từ trận trước hoặc từ ghế chờ; [] khi không có. Phiên ghế chỉ đổi matchId (HSET giữ hạn
  // cũ, không gia hạn), mỗi ghế có phiếu hiệp 1 như lúc bàn duyệt ghép ghế. Ghế chờ dùng xong thì xóa.
  private async writeOpenedMatch(
    dayPackage: IDayPackage,
    match: IDayPackageMatch,
    openId: string,
    seats: IJudgeSeat[],
  ): Promise<IMatchRecords> {
    const matchId = match.id;
    const fresh = newMatchRecords(match, new Date(), openId);
    const records: IMatchRecords = {
      ...fresh,
      detail: { ...fresh.detail, judges: seats },
    };
    const tx = this.redis
      .multi()
      .del(SEATS_CARRY_KEY)
      .del(matchAuditKey(matchId))
      .del(matchScoreLiveKey(matchId));
    for (let round = 2; round <= match.round_count + 1; round++)
      tx.del(roundTimerKey(matchId, round));
    tx.hSet(matchDetailKey(matchId), detailToHash(records.detail))
      .set(
        roundTimerKey(matchId, records.detail.timer_round),
        JSON.stringify(records.timer),
      )
      .set(matchMedicalKey(matchId), JSON.stringify(records.medical))
      .lPush(matchAuditKey(matchId), JSON.stringify(records.audit[0]))
      .set(SLOT_MATCH_KEY, String(matchId))
      .rPush(
        OUTBOX_KEY,
        JSON.stringify(openCommand(dayPackage, match, openId)),
      );
    for (const seat of seats)
      tx.hSet(judgeSessionKey(seat.judgeId), 'matchId', String(matchId)).hSet(
        judgeScoreKey(matchId, records.detail.current_round, seat.judgeId),
        defaultSheet(),
      );
    await tx.exec();
    return records;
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
      timer: parseRoundTimer(timer),
      medical: parseMedical(medical),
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

  // Yêu cầu ghép ghế đang chờ (laptop chỉ một sàn nên không lọc theo sàn), cũ trước. Bỏ yêu cầu gửi từ trước khi bàn
  // đổi giải (judgeId của giải cũ, hết hạn sau 5 phút): bàn không duyệt được.
  private async readPending(): Promise<IPinPending[]> {
    const prefix = judgeIdPrefix(await this.dayPackageStore.eventId());
    const keys: string[] = [];
    for await (const batch of this.redis.scanIterator({
      MATCH: PIN_PENDING_PATTERN,
    }))
      keys.push(...batch);
    const requests = await Promise.all(
      keys.map(async (key) => {
        const hash = await this.redis.hGetAll(key);
        if (!hash.judgeId?.startsWith(prefix)) return null;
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
