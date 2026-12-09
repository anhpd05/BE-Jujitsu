import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { VENUE_KEY_HEADER } from '../../common/constants';

// Kênh V: chỉ laptop sân có khóa VENUE_API_KEY mới gọi được. Sai hoặc thiếu khóa → 401 VENUE_KEY_INVALID.
@Injectable()
export class VenueApiKeyGuard implements CanActivate {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = Buffer.from(config.getOrThrow<string>('VENUE_API_KEY'));
  }

  // So khóa bằng timingSafeEqual: thời gian so không lộ khóa đúng được bao nhiêu ký tự.
  // timingSafeEqual đòi hai buffer cùng độ dài, nên độ dài khác thì từ chối trước.
  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().headers[
      VENUE_KEY_HEADER
    ];
    const given = typeof header === 'string' ? Buffer.from(header) : null;
    if (
      !given ||
      given.length !== this.key.length ||
      !timingSafeEqual(given, this.key)
    ) {
      throw new UnauthorizedException('VENUE_KEY_INVALID');
    }
    return true;
  }
}
