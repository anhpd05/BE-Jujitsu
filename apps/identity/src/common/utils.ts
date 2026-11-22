import { randomBytes } from 'node:crypto';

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
