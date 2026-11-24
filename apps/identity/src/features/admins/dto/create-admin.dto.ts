import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';
import { MaxUtf8Bytes, normalizeEmailField } from '../../../common/validators';

// Dữ liệu SUPER_ADMIN tạo tài khoản admin bằng mật khẩu tạm.
export class CreateAdminDto {
  /**
   * Email đăng nhập, tối đa 254 ký tự
   * @example "rbac.staff@gmail.com"
   */
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /**
   * Mật khẩu tạm, ít nhất 8 ký tự, tối đa 72 byte
   * @example "12345678"
   */
  // Không trim mật khẩu: khoảng trắng là một phần mật khẩu.
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72)
  password!: string;

  /**
   * Họ tên, 1–100 ký tự
   * @example "Nhân viên cân"
   */
  @IsString()
  @Length(1, 100)
  full_name!: string;

  /**
   * Id role gán cho tài khoản; không nhận role SUPER_ADMIN
   * @example 2
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  role_id!: number;
}
