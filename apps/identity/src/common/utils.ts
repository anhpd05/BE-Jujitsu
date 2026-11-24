import { randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { RedisClient } from '@org/configuration/redis.module';
import { QueryFailedError } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION, REDIS_KEYS } from './constants';

// 'us' → 'us_<32 hex>'. Id ngẫu nhiên nên không đoán được id kế tiếp như số tự tăng.
export function generateId(prefix: 'us' | 'ad' | 'ses'): string {
  return `${prefix}_${randomBytes(16).toString('hex')}`;
}

// Email lưu chữ thường để "A@x.com" và "a@x.com" là một tài khoản (R7).
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Tạo đối tượng Error báo Redis trả về kết quả sai dạng; chỉ tạo lỗi, người gọi tự ném.
// Script Lua trả về kiểu không như đã viết (sai script hoặc sai phiên bản Redis).
export function unexpectedRedisReplyError(): Error {
  return new Error('Redis trả kết quả không đúng dạng');
}

// Kiểm lỗi có phải do trùng unique index của Postgres không.
export function isUniqueViolation(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const driverError: unknown = err.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === POSTGRES_UNIQUE_VIOLATION
  );
}

// Xóa cache hồ sơ /admin/me của các admin (đổi quyền của role, gán role, khóa); Redis lỗi thì 503 để FE không
// tiếp tục thấy quyền cũ trong 1 giờ cache.
export async function clearAdminProfileCache(
  redis: RedisClient,
  adminIds: readonly string[],
): Promise<void> {
  if (adminIds.length === 0) return;
  try {
    await redis.del(adminIds.map((id) => REDIS_KEYS.profile('admin', id)));
  } catch {
    throw new ServiceUnavailableException('PROFILE_CACHE_UNAVAILABLE');
  }
}
