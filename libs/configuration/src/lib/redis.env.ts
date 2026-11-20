// PHIẾU KIỂM "redis": service dùng Redis chọn phiếu này ở bước ① (env.validation.ts).
//   Dùng cho: scoring (redis-scoring), commerce (redis-commerce). Redis dev không mật khẩu (D13).
//   → kết quả { REDIS_URL }, sau đó RedisModule (redis.module.ts) tự lấy ra để kết nối
import { type EnvSlice, readUrl } from './validate-env';

export interface RedisEnv {
  REDIS_URL: string;
}

export const redisEnv: EnvSlice<RedisEnv> = (raw, errors) => ({
  REDIS_URL: readUrl(raw, 'REDIS_URL', ['redis://', 'rediss://'], errors),
});
