import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { ACCOUNT_TYPES, type AccountType } from '@org/guards/auth.model';
import {
  MAX_SESSIONS_PER_ACCOUNT,
  REDIS_KEYS,
  REFRESH_GRACE_MS,
  REFRESH_TTL_MS,
  SESSION_KEY_PREFIX,
} from '../../common/constants';
import { generateId, unexpectedRedisReplyError } from '../../common/utils';
import {
  buildRefreshToken,
  createNonce,
  parseRefreshToken,
  verifyRefreshTokenSignature,
  type IParsedRefreshToken,
  type ISessionOwner,
} from './refresh-token';
import {
  CREATE_SESSION_SCRIPT,
  END_OTHER_SESSIONS_SCRIPT,
  END_SESSION_SCRIPT,
  ROTATE_SESSION_SCRIPT,
} from './session.scripts';

export interface INewSession {
  sid: string;
  refreshToken: string;
  expiresAt: number;
}

export type RotateRefreshTokenResult =
  | { status: 'ROTATED' | 'GRACE'; refreshToken: string; expiresAt: number }
  | { status: 'REUSE' | 'DENIED' | 'INVALID' };

// Phiên đăng nhập lưu trong Redis: tạo khi đăng nhập, đổi refresh token khi làm mới, xóa khi đăng xuất.
@Injectable()
export class SessionService {
  private readonly hmacKey: Buffer;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    config: ConfigService,
  ) {
    this.hmacKey = Buffer.from(
      config.getOrThrow<string>('REFRESH_TOKEN_HMAC_KEY'),
      'hex',
    );
  }

  // Tạo phiên đăng nhập mới trong Redis; trả sid, refresh token đời 0 và thời điểm hết hạn. Redis trả sai dạng thì ném lỗi.
  async createSession(
    type: AccountType,
    accountId: string,
  ): Promise<INewSession> {
    const sid = generateId('ses');
    const nonce = createNonce();
    const expiresAt = await this.redis.eval(CREATE_SESSION_SCRIPT, {
      keys: [
        REDIS_KEYS.accountSessions(type, accountId),
        REDIS_KEYS.session(sid),
      ],
      arguments: [
        sid,
        accountId,
        type,
        nonce,
        String(MAX_SESSIONS_PER_ACCOUNT),
        String(REFRESH_TTL_MS),
        SESSION_KEY_PREFIX,
      ],
    });
    if (typeof expiresAt !== 'number') throw unexpectedRedisReplyError();
    const refreshToken = buildRefreshToken(
      this.hmacKey,
      { sid, gen: 0, nonce },
      { type, accountId, expiresAt },
    );
    return { sid, refreshToken, expiresAt };
  }

  // Chỉ đọc: tìm chủ phiên và kiểm chữ ký token. Sai bất kỳ chỗ nào → null, không ghi/xóa gì
  // (người gửi token rác không được phép làm mất phiên của người khác).
  async findSessionOwner(
    refreshToken: string,
  ): Promise<{ token: IParsedRefreshToken; owner: ISessionOwner } | null> {
    const token = parseRefreshToken(refreshToken);
    if (!token) return null;
    const [accountId, type, expiresAt] = await this.redis.hmGet(
      REDIS_KEYS.session(token.sid),
      ['accountId', 'type', 'expiresAt'],
    );
    const accountType = ACCOUNT_TYPES.find((t) => t === type);
    if (!accountId || !accountType || !expiresAt) return null;
    const owner: ISessionOwner = {
      type: accountType,
      accountId,
      expiresAt: Number(expiresAt),
    };
    return verifyRefreshTokenSignature(this.hmacKey, token, owner)
      ? { token, owner }
      : null;
  }

  // Đổi refresh token cũ lấy token đời mới; trả ROTATED/GRACE kèm token, hoặc REUSE/DENIED/INVALID nếu không đổi được.
  // mode 'DENY' = tài khoản đã bị khóa: xóa phiên thay vì đổi token (Q1).
  // Không tự thử lại khi lỗi mạng: lỗi Redis nổi lên thành 503 ở AuthService.
  async rotateRefreshToken(
    token: IParsedRefreshToken,
    owner: ISessionOwner,
    mode: 'OK' | 'DENY',
  ): Promise<RotateRefreshTokenResult> {
    const reply = await this.redis.eval(ROTATE_SESSION_SCRIPT, {
      keys: [
        REDIS_KEYS.session(token.sid),
        REDIS_KEYS.accountSessions(owner.type, owner.accountId),
      ],
      arguments: [
        token.sid,
        owner.type,
        String(token.gen),
        token.nonce,
        mode,
        createNonce(),
        owner.accountId,
        String(owner.expiresAt),
        String(REFRESH_GRACE_MS),
      ],
    });
    if (!Array.isArray(reply) || !reply.every((x) => typeof x === 'string')) {
      throw unexpectedRedisReplyError();
    }
    const [status, gen, nonce] = reply;
    if (status === 'ROTATED' || status === 'GRACE') {
      // Dựng token từ đời + nonce Lua vừa trả, không đọc lại Redis.
      const refreshToken = buildRefreshToken(
        this.hmacKey,
        { sid: token.sid, gen: Number(gen), nonce },
        owner,
      );
      return { status, refreshToken, expiresAt: owner.expiresAt };
    }
    if (status === 'REUSE' || status === 'DENIED' || status === 'INVALID') {
      return { status };
    }
    throw unexpectedRedisReplyError();
  }

  // Xóa phiên khỏi Redis khi đăng xuất, kể cả mục trong danh sách phiên của tài khoản.
  async endSession(
    type: AccountType,
    accountId: string,
    sid: string,
  ): Promise<void> {
    await this.redis.eval(END_SESSION_SCRIPT, {
      keys: [
        REDIS_KEYS.session(sid),
        REDIS_KEYS.accountSessions(type, accountId),
      ],
      arguments: [sid],
    });
  }

  // Xóa mọi phiên của tài khoản trừ phiên `keepSid`: refresh token của các máy khác hết dùng được ngay.
  // Access token đã cấp cho các máy đó vẫn hợp lệ tới hết hạn (JWT không thu hồi được).
  async endOtherSessions(
    type: AccountType,
    accountId: string,
    keepSid: string,
  ): Promise<void> {
    await this.redis.eval(END_OTHER_SESSIONS_SCRIPT, {
      keys: [REDIS_KEYS.accountSessions(type, accountId)],
      arguments: [keepSid, SESSION_KEY_PREFIX],
    });
  }
}
