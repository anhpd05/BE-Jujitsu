import { Inject, Injectable } from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import type { AccountType } from '@org/guards/auth.model';
import {
  LOGIN_FAIL_WINDOW_SECONDS,
  LOGIN_LOCK_SECONDS,
  LOGIN_MAX_FAILURES,
  REDIS_KEYS,
} from '../../common/constants';
import { unexpectedRedisReplyError } from '../../common/utils';
import { LOGIN_ATTEMPTS_SCRIPT } from './login-attempts.script';

// Chặn dò mật khẩu theo (loại tài khoản + email + IP): sai quá LOGIN_MAX_FAILURES lần thì khóa tạm (Q3).
// Mọi hàm trả số ms còn bị khóa, 0 = không khóa.
@Injectable()
export class LoginAttemptsService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  // kiểm tra xem tài khoản có bị khóa không, trả số ms còn bị khóa (0 = không khóa).
  getLockRemainingMs(type: AccountType, email: string, ip: string) {
    return this.runScript('check', type, email, ip);
  }

  // ghi nhận 1 lần login thất bại, trả số ms còn bị khóa (0 = không khóa).
  recordFailedLogin(type: AccountType, email: string, ip: string) {
    return this.runScript('failure', type, email, ip);
  }

  // ghi nhận 1 lần login thành công, xóa số lần thất bại và khóa (nếu có).
  recordSuccessfulLogin(type: AccountType, email: string, ip: string) {
    return this.runScript('success', type, email, ip);
  }

  // hàm này sinh ra để chạy script Lua trên Redis, tránh race condition khi nhiều request cùng lúc ghi số lần thất bại và khóa.
  private async runScript(
    mode: 'check' | 'failure' | 'success',
    type: AccountType,
    email: string,
    ip: string,
  ): Promise<number> {
    // encodeURIComponent: email/IP có dấu ":" (IPv6) không làm lệch cấu trúc tên khóa.
    const keySuffix = `${type}:${encodeURIComponent(email)}:${encodeURIComponent(ip)}`;
    const lockRemainingMs = await this.redis.eval(LOGIN_ATTEMPTS_SCRIPT, {
      keys: [REDIS_KEYS.loginFail(keySuffix), REDIS_KEYS.loginLock(keySuffix)],
      arguments: [
        mode,
        String(LOGIN_MAX_FAILURES),
        String(LOGIN_FAIL_WINDOW_SECONDS),
        String(LOGIN_LOCK_SECONDS),
      ],
    });
    if (typeof lockRemainingMs !== 'number') throw unexpectedRedisReplyError();
    return lockRemainingMs;
  }
}
