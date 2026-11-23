import { registerDecorator } from 'class-validator';
import { normalizeEmail } from './utils';

// Decorator kiểm chuỗi dài tối đa `max` byte (UTF-8); vượt thì báo lỗi validation.
// bcrypt chỉ dùng 72 BYTE đầu: mật khẩu dài hơn thì phần đuôi bị bỏ qua âm thầm, nên chặn ngay lúc đăng ký.
export function MaxUtf8Bytes(max: number) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: target.constructor,
      propertyName,
      options: { message: `${propertyName} tối đa ${max} byte` },
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && Buffer.byteLength(value) <= max,
      },
    });
}

// Dùng với @Transform: chuẩn hóa email trong DTO (bỏ khoảng trắng, chữ thường); giá trị không phải chuỗi giữ nguyên để validator báo lỗi.
export const normalizeEmailField = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeEmail(value) : value;
