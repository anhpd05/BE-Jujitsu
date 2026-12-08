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

// Thoát ký tự đặc biệt của LIKE (% _ \) trong chuỗi tìm kiếm để tìm đúng chữ người dùng gõ.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
