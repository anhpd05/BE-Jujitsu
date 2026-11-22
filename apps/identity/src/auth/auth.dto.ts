import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
  registerDecorator,
} from 'class-validator';
import { normalizeEmail } from '../common/utils';

// Decorator kiểm chuỗi dài tối đa `max` byte (UTF-8); vượt thì báo lỗi validation.
// bcrypt chỉ dùng 72 BYTE đầu: mật khẩu dài hơn thì phần đuôi bị bỏ qua âm thầm, nên chặn ngay lúc đăng ký.
function MaxUtf8Bytes(max: number) {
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

// Chuẩn hóa email trong DTO (bỏ khoảng trắng, chữ thường); giá trị không phải chuỗi giữ nguyên để validator báo lỗi.
const normalizeEmailField = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeEmail(value) : value;

export class RegisterDto {
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Không trim mật khẩu: khoảng trắng là một phần mật khẩu.
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72)
  password!: string;

  @IsString()
  @Length(1, 100)
  full_name!: string;

  @IsOptional()
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;
}

export class LoginDto {
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Không kiểm 72 byte ở đây: nói "mật khẩu quá dài" là lộ thông tin; AuthService coi như sai mật khẩu.
  @IsString()
  @Length(1, 200)
  password!: string;
}

export class RefreshDto {
  @IsString()
  @Length(1, 200)
  refresh_token!: string;
}
