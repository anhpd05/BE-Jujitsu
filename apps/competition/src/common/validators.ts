import { registerDecorator } from 'class-validator';
import { MIN_BIRTH_YEAR } from './constants';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// Dùng với @Transform: bỏ khoảng trắng hai đầu chuỗi; giá trị không phải chuỗi giữ nguyên để validator báo lỗi.
export const trimStringField = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Dùng với @Transform: đổi chữ hoa; giá trị không phải chuỗi giữ nguyên để validator báo lỗi.
export const upperCaseStringField = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

// Query string luôn là chuỗi: "true"/"false" đổi sang boolean, chuỗi khác giữ nguyên để IsBoolean báo lỗi.
export const parseBooleanQuery = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

// Dùng với @Transform: id gửi dạng chuỗi số ("351") đổi sang số; giá trị khác giữ nguyên để validator báo lỗi.
export const parseIdField = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

// Kiểm `value` là ngày dạng YYYY-MM-DD có thật trên lịch (không có 31/02).
export function isCalendarDate(value: string): boolean {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  // Date tự đẩy ngày sai sang tháng sau (31/02 → 03/03), nên so lại từng phần để bắt ngày không có thật.
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// Kiểm `value` là ngày sinh dạng YYYY-MM-DD có thật trên lịch, từ năm 1900 đến hôm nay (giờ UTC).
export function isValidBirthDate(value: unknown): boolean {
  if (typeof value !== 'string' || !isCalendarDate(value)) return false;
  return (
    Number(value.slice(0, 4)) >= MIN_BIRTH_YEAR &&
    Date.parse(`${value}T00:00:00Z`) <= Date.now()
  );
}

// Decorator kiểm trường là ngày sinh hợp lệ (xem isValidBirthDate); sai thì báo lỗi validation 400.
export function IsBirthDate() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isBirthDate',
      target: target.constructor,
      propertyName,
      options: {
        message: `${propertyName} phải có dạng YYYY-MM-DD, từ năm ${MIN_BIRTH_YEAR} đến hôm nay`,
      },
      validator: { validate: isValidBirthDate },
    });
}
