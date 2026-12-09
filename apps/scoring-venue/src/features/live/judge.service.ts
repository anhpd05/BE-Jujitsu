import { randomBytes, randomInt } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  AUDIT_LIMIT,
  JUDGE_SEAT_COUNT,
  JUDGE_SESSION_TTL_SECONDS,
  judgeScoreKey,
  judgeSessionKey,
  matchAuditKey,
  matchDetailKey,
  PIN_PENDING_TTL_SECONDS,
  PIN_TTL_SECONDS,
  pinKey,
  pinPendingKey,
} from '../../common/constants';
import { DayPackageStore } from '../day-package/day-package.store';
import {
  auditEntry,
  type IJudgeSeat,
  type IMatchRecords,
  judgePos,
} from './live-state';
import { LiveService } from './live.service';
import {
  applyScoreUpdate,
  defaultSheet,
  type IScoreUpdate,
  reopenSheet,
  type ScoreSheet,
  type SheetRejectCode,
  submitSheet,
} from './score-sheet';

/** Mã từ chối lệnh giám định / ghép ghế; FE hiện câu báo theo mã. */
export type JudgeRejectCode =
  | SheetRejectCode
  | 'NO_MATCH_OPEN'
  | 'PIN_INVALID'
  | 'PENDING_NOT_FOUND'
  | 'JUDGE_NOT_SEATED'
  | 'SEAT_TAKEN'
  | 'ROUND_STALE';

export type JudgeAck = { ok: true } | { ok: false; code: JudgeRejectCode };

/** Phiên ghế giám định (`venue:judge-session:<judgeId>`). */
export interface IJudgeSession {
  judgeId: string;
  matchId: number;
  position: number;
}

/** Kết quả duyệt / từ chối: máy chờ (socketId) cần được báo, cùng ghế và judgeId của nó. */
export interface IPendingDecision {
  socketId: string;
  judgeId: string;
  position: number;
}

// Ghép ghế và phiếu điểm của giám định, theo MMA: PIN một lần → yêu cầu chờ → bàn duyệt → phiên ghế (judgeId);
// giám định chỉ ghi được phiếu của judgeId trong phiên socket, nên máy J2 không chạm được phiếu J1. Mọi lệnh ghi dùng
// chung hàng `LiveService.exclusive` với lệnh đồng hồ.
@Injectable()
export class JudgeService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly liveService: LiveService,
    private readonly dayPackageStore: DayPackageStore,
  ) {}

  // Bàn tạo PIN cho một máy giám định mới (POST /pins). Chưa mở trận → 409 NO_MATCH_OPEN.
  createPin(): Promise<{ pin: string; judgeId: string }> {
    return this.liveService.exclusive(async () => {
      const current = await this.liveService.readCurrent();
      const dayPackage = await this.dayPackageStore.get();
      if (!current || current.detail.status !== 'LIVE' || !dayPackage)
        throw new ConflictException('NO_MATCH_OPEN');
      // judgeId như generateJudgeId của MMA: ju_<T = TTTTC>_<eventId>_<8 hex>.
      const judgeId = `ju_T_${dayPackage.event_id}_${randomBytes(4).toString('hex')}`;
      // PIN 6 số chưa ai giữ; tạo và đặt hạn trong một MULTI (venue chết giữa chừng không để lại PIN vô hạn).
      // Trùng PIN đang có thì hSetNX trả 0 và expire NX không đụng hạn của PIN kia; bốc lại.
      for (;;) {
        const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const [created] = await this.redis
          .multi()
          .hSetNX(pinKey(pin), 'judgeId', judgeId)
          .expire(pinKey(pin), PIN_TTL_SECONDS, 'NX')
          .exec();
        if (Number(created) === 1) return { pin, judgeId };
      }
    });
  }

  // Máy giám định gửi PIN + ghế (1–3). PIN dùng một lần: đọc xong là xoá, kể cả khi bàn từ chối sau đó.
  submitPin(
    socketId: string,
    pincode: string,
    position: number,
  ): Promise<{ ok: true; pendingToken: string } | JudgeAck> {
    return this.liveService.exclusive(async () => {
      const current = await this.liveService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      // Đọc rồi chiếm PIN: DEL trả 0 nghĩa là PIN vừa hết hạn giữa hai lệnh → coi như sai.
      const { judgeId } = await this.redis.hGetAll(pinKey(pincode));
      if (!judgeId || !(await this.redis.del(pinKey(pincode))))
        return { ok: false, code: 'PIN_INVALID' };
      const pendingToken = randomBytes(16).toString('hex');
      await this.redis
        .multi()
        .hSet(pinPendingKey(pendingToken), {
          judgeId,
          pincode,
          position: String(position),
          socketId,
          requestedAt: String(Date.now()),
        })
        .expire(pinPendingKey(pendingToken), PIN_PENDING_TTL_SECONDS)
        .exec();
      this.liveService.notify();
      return { ok: true, pendingToken };
    });
  }

  // Bàn duyệt: ghế nhận judgeId, tạo phiên ghế và phiếu hiệp hiện hành. Ghế đang có người → SEAT_TAKEN và giữ yêu
  // cầu chờ (bàn gỡ người cũ rồi duyệt lại); không âm thầm thay máy, để phiếu đã chấm của ghế không biến mất.
  approve(
    pendingToken: string,
  ): Promise<{ ok: true; decision: IPendingDecision } | JudgeAck> {
    return this.liveService.exclusive(async () => {
      const current = await this.liveService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      const { matchId, detail } = current;
      const waiting = await this.redis.hGetAll(pinPendingKey(pendingToken));
      if (!waiting.judgeId) return { ok: false, code: 'PENDING_NOT_FOUND' };
      if (detail.judges.some((s) => s.position === Number(waiting.position)))
        return { ok: false, code: 'SEAT_TAKEN' };
      const request = await this.takePending(pendingToken);
      if (!request) return { ok: false, code: 'PENDING_NOT_FOUND' };
      const judges: IJudgeSeat[] = [
        ...detail.judges,
        {
          judgeId: request.judgeId,
          position: request.position,
          pin: request.pincode,
          name: '',
        },
      ].sort((a, b) => a.position - b.position);
      const sheetKey = judgeScoreKey(
        matchId,
        detail.current_round,
        request.judgeId,
      );
      const tx = this.redis
        .multi()
        .hSet(matchDetailKey(matchId), { judges: JSON.stringify(judges) })
        .hSet(judgeSessionKey(request.judgeId), {
          judgeId: request.judgeId,
          matchId: String(matchId),
          position: String(request.position),
        })
        .expire(judgeSessionKey(request.judgeId), JUDGE_SESSION_TTL_SECONDS)
        .hSet(sheetKey, defaultSheet());
      appendAudit(
        tx,
        matchId,
        `Duyệt ghép giám định vào ${judgePos(request.position)}`,
        judgePos(request.position),
      );
      await tx.exec();
      this.liveService.notify();
      return {
        ok: true,
        decision: {
          socketId: request.socketId,
          judgeId: request.judgeId,
          position: request.position,
        },
      };
    });
  }

  // Bàn từ chối yêu cầu ghép; máy chờ được báo để nhập PIN mới.
  reject(
    pendingToken: string,
  ): Promise<{ ok: true; decision: IPendingDecision } | JudgeAck> {
    return this.liveService.exclusive(async () => {
      const request = await this.takePending(pendingToken);
      if (!request) return { ok: false, code: 'PENDING_NOT_FOUND' };
      const current = await this.liveService.readCurrent();
      if (current) {
        const tx = this.redis.multi();
        appendAudit(
          tx,
          current.matchId,
          `Từ chối yêu cầu ghép ${judgePos(request.position)}`,
          judgePos(request.position),
        );
        await tx.exec();
      }
      this.liveService.notify();
      return {
        ok: true,
        decision: {
          socketId: request.socketId,
          judgeId: request.judgeId,
          position: request.position,
        },
      };
    });
  }

  // Bàn gỡ ghế: phiên ghế bị xoá ngay (lệnh sau của máy đó bị từ chối); phiếu đã chấm giữ nguyên như MMA.
  remove(
    position: number,
  ): Promise<{ ok: true; judgeId: string | null } | JudgeAck> {
    return this.liveService.exclusive(async () => {
      const current = await this.liveService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      const { matchId, detail } = current;
      const seat = detail.judges.find((s) => s.position === position);
      if (!seat) return { ok: true, judgeId: null };
      const judges = detail.judges.filter((s) => s.position !== position);
      const tx = this.redis
        .multi()
        .hSet(matchDetailKey(matchId), { judges: JSON.stringify(judges) })
        .del(judgeSessionKey(seat.judgeId));
      appendAudit(
        tx,
        matchId,
        `Gỡ giám định ${judgePos(position)}`,
        judgePos(position),
      );
      await tx.exec();
      this.liveService.notify();
      return { ok: true, judgeId: seat.judgeId };
    });
  }

  // Máy chờ duyệt ngắt socket (đóng tab): bỏ yêu cầu để bàn không duyệt nhầm máy đã đi.
  dropPending(pendingToken: string): Promise<void> {
    return this.liveService.exclusive(async () => {
      if (await this.redis.del(pinPendingKey(pendingToken)))
        this.liveService.notify();
    });
  }

  /** Phiên ghế còn hạn; judgeId rỗng hoặc không phải chuỗi → null. */
  async session(judgeId: unknown): Promise<IJudgeSession | null> {
    if (typeof judgeId !== 'string' || judgeId === '') return null;
    const hash = await this.redis.hGetAll(judgeSessionKey(judgeId));
    if (!hash.judgeId) return null;
    return {
      judgeId: hash.judgeId,
      matchId: Number(hash.matchId),
      position: Number(hash.position),
    };
  }

  // score_update: một trường, giá trị tuyệt đối, vào phiếu của chính judgeId ở hiệp hiện hành.
  scoreUpdate(judgeId: string, update: IScoreUpdate): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, update.round, async (sheet) => {
      const result = applyScoreUpdate(sheet, update);
      return 'reject' in result ? result : { changes: result.changes };
    });
  }

  // score_submit: nộp phiếu; đã nộp thì chỉ xác nhận lại.
  submit(judgeId: string, round: number): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, round, async (sheet, pos) => {
      const result = submitSheet(sheet, Date.now());
      if ('reject' in result) return result;
      return result.changes
        ? { changes: result.changes, audit: `${pos} gửi điểm hiệp ${round}` }
        : { changes: null };
    });
  }

  // score_reopen: mở lại phiếu đã nộp, chưa duyệt.
  reopen(judgeId: string, round: number): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, round, async (sheet, pos) => {
      const result = reopenSheet(sheet);
      if ('reject' in result) return result;
      return {
        changes: result.changes,
        audit: `${pos} mở lại phiếu hiệp ${round} để sửa`,
      };
    });
  }

  // Khung chung của lệnh phiếu: trận đang chấm, judgeId còn ngồi ghế, round là hiệp đang chấm; đọc phiếu (chưa có
  // thì phiếu mặc định), áp thay đổi, ghi và báo tab.
  private onOwnSheet(
    judgeId: string,
    round: number,
    change: (
      sheet: ScoreSheet,
      pos: string,
    ) => Promise<
      | { changes: ScoreSheet | null; audit?: string }
      | { reject: SheetRejectCode }
    >,
  ): Promise<JudgeAck> {
    return this.liveService.exclusive(async () => {
      const current = await this.liveService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      const seat = seatOf(current, judgeId);
      if (!seat) return { ok: false, code: 'JUDGE_NOT_SEATED' };
      if (round !== current.detail.current_round)
        return { ok: false, code: 'ROUND_STALE' };
      const key = judgeScoreKey(current.matchId, round, judgeId);
      const stored = await this.redis.hGetAll(key);
      const sheet = stored.submitted ? stored : defaultSheet();
      const pos = judgePos(seat.position);
      const result = await change(sheet, pos);
      if ('reject' in result) return { ok: false, code: result.reject };
      if (!result.changes) return { ok: true };
      const tx = this.redis.multi().hSet(key, { ...sheet, ...result.changes });
      if (result.audit)
        appendAudit(tx, current.matchId, result.audit, pos, pos);
      await tx.exec();
      this.liveService.notify();
      return { ok: true };
    });
  }

  // Lấy và xoá yêu cầu chờ (một lần duy nhất như MMA: DEL trả 1 mới xử lý).
  private async takePending(token: string) {
    const hash = await this.redis.hGetAll(pinPendingKey(token));
    if (!hash.judgeId || !(await this.redis.del(pinPendingKey(token))))
      return null;
    return {
      judgeId: hash.judgeId,
      pincode: hash.pincode,
      position: Number(hash.position),
      socketId: hash.socketId,
    };
  }
}

/** Số ghế hợp lệ của payload (1…JUDGE_SEAT_COUNT). */
export function isSeatPosition(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= JUDGE_SEAT_COUNT
  );
}

function seatOf(current: IMatchRecords, judgeId: string) {
  return current.detail.judges.find((seat) => seat.judgeId === judgeId);
}

/** Phần của transaction Redis mà appendAudit cần (multi() tích lệnh vào chính nó). */
interface IAuditWriter {
  lPush(key: string, element: string): unknown;
  lTrim(key: string, start: number, stop: number): unknown;
}

// Thêm một dòng nhật ký vào transaction (mới nhất ở đầu, giữ AUDIT_LIMIT dòng).
function appendAudit(
  tx: IAuditWriter,
  matchId: number,
  message: string,
  pos: string,
  actor = 'Trọng tài chính',
): void {
  tx.lPush(
    matchAuditKey(matchId),
    JSON.stringify(auditEntry(new Date(), message, actor, pos)),
  );
  tx.lTrim(matchAuditKey(matchId), 0, AUDIT_LIMIT - 1);
}
