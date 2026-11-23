// Test chạy với Redis thật mà REDIS_URL trỏ tới (máy dev: redis-identity trên VPS). Dùng database 14 (session dùng 15)
// để 2 file test chạy song song không xóa khóa của nhau, và không đụng dữ liệu app ở database 0.
// Không có REDIS_URL (CI) thì bỏ qua. Khóa của lần chạy cuối để lại (đều có TTL) để nhóm xem được trong database 14.
import {
  connectRedis,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  LOGIN_LOCK_SECONDS,
  LOGIN_MAX_FAILURES,
  REDIS_KEYS,
} from '../../common/constants';
import { LoginAttemptsService } from './login-attempts.service';

const TEST_REDIS_DB = 14;
const redisUrl = process.env.REDIS_URL ?? '';
const describeWithRedis = redisUrl ? describe : describe.skip;

let redis: RedisClient;
let loginAttempts: LoginAttemptsService;

// Xóa mọi khóa identity:* trong database test để mỗi test bắt đầu từ trạng thái sạch.
async function deleteIdentityKeys() {
  for await (const keys of redis.scanIterator({ MATCH: 'identity:*' })) {
    if (keys.length > 0) await redis.del(keys);
  }
}

describeWithRedis(
  `LoginAttemptsService (Redis thật, db ${TEST_REDIS_DB})`,
  () => {
    beforeAll(async () => {
      const url = new URL(redisUrl);
      url.pathname = `/${TEST_REDIS_DB}`;
      redis = await connectRedis(url.toString());
      loginAttempts = new LoginAttemptsService(redis);
    });

    beforeEach(deleteIdentityKeys);

    afterAll(() => redis.close());

    it('sai dưới ngưỡng trả 0, lần chạm ngưỡng bị khóa; đăng nhập đúng khi đang khóa vẫn bị khóa', async () => {
      const args = ['user', 'a@x.com', '::1'] as const;
      expect(REDIS_KEYS.loginLock(...args)).toBe(
        'identity:login-lock:user:a@x.com:--1',
      );
      for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) {
        expect(await loginAttempts.recordFailedLogin(...args)).toBe(0);
      }
      expect(await redis.pTTL(REDIS_KEYS.loginFail(...args))).toBeGreaterThan(
        0,
      );
      expect(await loginAttempts.recordFailedLogin(...args)).toBe(
        LOGIN_LOCK_SECONDS * 1000,
      );
      expect(
        await loginAttempts.recordSuccessfulLogin(...args),
      ).toBeGreaterThan(0);
      expect(await loginAttempts.getLockRemainingMs(...args)).toBeGreaterThan(
        0,
      );
      expect(await redis.pTTL(REDIS_KEYS.loginLock(...args))).toBeGreaterThan(
        0,
      );
    });

    it('sai đồng thời vượt ngưỡng: đúng (ngưỡng - 1) lần trả 0, các lần còn lại báo khóa', async () => {
      const results = await Promise.all(
        Array.from({ length: LOGIN_MAX_FAILURES + 1 }, () =>
          loginAttempts.recordFailedLogin('admin', 'b@x.com', '1.2.3.4'),
        ),
      );
      expect(results.filter((ms) => ms === 0)).toHaveLength(
        LOGIN_MAX_FAILURES - 1,
      );
      const locked = results.filter((ms) => ms > 0);
      expect(locked).toHaveLength(2);
      locked.forEach((ms) =>
        expect(ms).toBeLessThanOrEqual(LOGIN_LOCK_SECONDS * 1000),
      );
    });
  },
);
