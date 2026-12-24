import { BadRequestException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION } from './constants';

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

// Idempotency-Key: 8–64 ký tự chữ, số, gạch ngang, gạch dưới (app thường gửi UUID).
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// Trả header Idempotency-Key hợp lệ; thiếu hoặc sai dạng thì 400 IDEMPOTENCY_KEY_REQUIRED.
export function requireIdempotencyKey(key: string | undefined): string {
  if (!key || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');
  }
  return key;
}

// Thoát ký tự đặc biệt của LIKE (% _ \) trong chuỗi tìm kiếm để tìm đúng chữ người dùng gõ.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
