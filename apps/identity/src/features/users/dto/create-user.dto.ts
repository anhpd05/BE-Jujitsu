import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { MaxUtf8Bytes, normalizeEmailField } from '../../../common/validators';

// Dữ liệu tạo fan: dùng cho đăng ký (RegisterDto kế thừa) và admin tạo fan.
export class CreateUserDto {
  /**
   * Email đăng nhập, tối đa 254 ký tự
   * @example "user3@gmail.com"
   */
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /**
   * Mật khẩu, ít nhất 8 ký tự, tối đa 72 byte
   * @example "12345678"
   */
  // Không trim mật khẩu: khoảng trắng là một phần mật khẩu.
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72)
  password!: string;

  /**
   * Họ tên, 1–100 ký tự
   * @example "Nguyễn Văn A"
   */
  @IsString()
  @Length(1, 100)
  full_name!: string;

  /**
   * Số điện thoại, không bắt buộc: 8–15 chữ số, có thể có dấu + ở đầu
   * @example "0912345678"
   */
  @IsOptional()
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;
}
