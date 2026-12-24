import { QueryFailedError } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION, VN_UTC_OFFSET_MS } from './constants';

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

// Đổi chuỗi ISO 8601 (đã qua @IsISO8601) thành Date; null giữ nguyên (xóa giá trị), undefined giữ nguyên (không đổi).
export function parseIsoDate(value: string): Date;
export function parseIsoDate(value: string | null): Date | null;
export function parseIsoDate(
  value: string | null | undefined,
): Date | null | undefined;
export function parseIsoDate(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined || value === null) return value;
  return new Date(value);
}

// Thoát ký tự đặc biệt của LIKE (% _ \) trong chuỗi tìm kiếm để tìm đúng chữ người dùng gõ.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// Bỏ dấu tiếng Việt, giữ nguyên hoa thường: "Đức Ánh" → "Duc Anh". Cùng quy tắc với cột tìm kiếm viết bằng SQL.
export function stripDiacritics(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

// "YYYY-MM-DDTHH:mm" giờ VN → Date.
export function fromVnLocal(value: string): Date {
  return new Date(Date.parse(`${value}:00Z`) - VN_UTC_OFFSET_MS);
}

// Date → "YYYY-MM-DDTHH:mm" giờ VN.
export function toVnLocal(value: Date): string {
  return new Date(value.getTime() + VN_UTC_OFFSET_MS)
    .toISOString()
    .slice(0, 16);
}
