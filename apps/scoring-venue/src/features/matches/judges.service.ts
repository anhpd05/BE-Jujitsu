import { randomBytes, randomInt } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  JUDGE_SEAT_COUNT,
  JUDGE_SESSION_TTL_SECONDS,
  judgeScoreKey,
  judgeSessionKey,
  matchDetailKey,
  PIN_PENDING_TTL_SECONDS,
  PIN_TTL_SECONDS,
  pinKey,
  pinPendingKey,
} from '../../common/constants';
import { DayPackageStore } from '../day-package/day-package.store';
import { MatchesService } from './matches.service';
import {
  appendAudit,
  defaultSheet,
  judgeIdPrefix,
  judgePos,
} from './matches.utils';
import type {
  IJudgeSeat,
  IJudgeSession,
  IPendingDecision,
  JudgeAck,
} from './types/matches.types';

// Ghép ghế giám định theo MMA: PIN một lần → yêu cầu chờ → bàn duyệt → phiên ghế (judgeId, cũng là token socket của
// máy giám định). Mọi lệnh ghi dùng chung hàng `MatchesService.exclusive` với lệnh đồng hồ và phiếu điểm.
@Injectable()
export class JudgesService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly matchesService: MatchesService,
    private readonly dayPackageStore: DayPackageStore,
  ) {}

  // Bàn tạo PIN cho một máy giám định mới (POST /pins). Chưa mở trận → 409 NO_MATCH_OPEN.
  createPin(): Promise<{ pin: string; judgeId: string }> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      const eventId = await this.dayPackageStore.eventId();
      if (!current || current.detail.status !== 'LIVE' || eventId === null)
        throw new ConflictException('NO_MATCH_OPEN');
      const judgeId = `${judgeIdPrefix(eventId)}${randomBytes(4).toString('hex')}`;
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

  // Máy giám định gửi PIN + ghế (1–3). PIN dùng một lần: đọc xong là xoá, kể cả khi bàn từ chối sau đó. PIN tạo ở giải
  // trước khi bàn đổi giải (còn hạn 5 phút) cũng coi như sai.
  submitPin(
    socketId: string,
    pincode: string,
    position: number,
  ): Promise<{ ok: true; pendingToken: string } | JudgeAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      // Đọc rồi chiếm PIN: DEL trả 0 nghĩa là PIN vừa hết hạn giữa hai lệnh → coi như sai.
      const { judgeId } = await this.redis.hGetAll(pinKey(pincode));
      if (!judgeId || !(await this.redis.del(pinKey(pincode))))
        return { ok: false, code: 'PIN_INVALID' };
      if (
        !judgeId.startsWith(judgeIdPrefix(await this.dayPackageStore.eventId()))
      )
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
      this.matchesService.notify();
      return { ok: true, pendingToken };
    });
  }

  // Bàn duyệt: ghế nhận judgeId, tạo phiên ghế và phiếu hiệp hiện hành. Ghế đang có người → SEAT_TAKEN và giữ yêu
  // cầu chờ (bàn gỡ người cũ rồi duyệt lại); không âm thầm thay máy, để phiếu đã chấm của ghế không biến mất. Yêu cầu
  // gửi từ trước khi bàn đổi giải (judgeId của giải cũ) → PENDING_NOT_FOUND, như khi bàn không thấy nó.
  approve(
    pendingToken: string,
  ): Promise<{ ok: true; decision: IPendingDecision } | JudgeAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      const { matchId, detail } = current;
      const waiting = await this.redis.hGetAll(pinPendingKey(pendingToken));
      const eventId = await this.dayPackageStore.eventId();
      if (!waiting.judgeId?.startsWith(judgeIdPrefix(eventId)))
        return { ok: false, code: 'PENDING_NOT_FOUND' };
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
      this.matchesService.notify();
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
    return this.matchesService.exclusive(async () => {
      const request = await this.takePending(pendingToken);
      if (!request) return { ok: false, code: 'PENDING_NOT_FOUND' };
      const current = await this.matchesService.readCurrent();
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
      this.matchesService.notify();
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
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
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
      this.matchesService.notify();
      return { ok: true, judgeId: seat.judgeId };
    });
  }

  // Máy chờ duyệt ngắt socket (đóng tab): bỏ yêu cầu để bàn không duyệt nhầm máy đã đi.
  dropPending(pendingToken: string): Promise<void> {
    return this.matchesService.exclusive(async () => {
      if (await this.redis.del(pinPendingKey(pendingToken)))
        this.matchesService.notify();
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
