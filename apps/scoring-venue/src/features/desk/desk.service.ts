import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DESK_TOKEN_TTL_SECONDS, deskSessionKey } from '../../common/constants';

// Phiên bàn trọng tài chính: nhập đúng VENUE_DESK_CODE thì nhận token sống 24 giờ trong Redis local. Không dùng tài
// khoản cloud để mất Internet vẫn vào được bàn.
@Injectable()
export class DeskService {
  private readonly deskCodeDigest: Buffer;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    config: ConfigService,
  ) {
    this.deskCodeDigest = digest(config.getOrThrow<string>('VENUE_DESK_CODE'));
  }

  // Sai mã → 401 DESK_CODE_INVALID. So bằng timingSafeEqual trên băm SHA-256 để hai bên luôn cùng độ dài.
  async login(code: string): Promise<{ token: string }> {
    if (!timingSafeEqual(digest(code), this.deskCodeDigest))
      throw new UnauthorizedException('DESK_CODE_INVALID');
    const token = randomBytes(32).toString('base64url');
    await this.redis.set(deskSessionKey(token), '1', {
      EX: DESK_TOKEN_TTL_SECONDS,
    });
    return { token };
  }

  // Thu hồi phiên bàn; token rỗng hoặc không phải chuỗi thì bỏ qua.
  async logout(token: unknown): Promise<void> {
    if (typeof token === 'string' && token !== '')
      await this.redis.del(deskSessionKey(token));
  }

  // Token còn hạn không; token rỗng hoặc không phải chuỗi thì false.
  async isValid(token: unknown): Promise<boolean> {
    if (typeof token !== 'string' || token === '') return false;
    return (await this.redis.exists(deskSessionKey(token))) === 1;
  }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
