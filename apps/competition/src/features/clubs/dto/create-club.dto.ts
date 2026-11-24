import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  CLUB_SHORT_NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Dữ liệu BTC gửi khi thêm CLB; chỉ `name` bắt buộc, trường chữ khác không gửi thì lưu chuỗi rỗng.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class CreateClubDto {
  /**
   * Tên CLB, 1–255 ký tự
   * @example "CLB Jujitsu Hà Nội"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Tên viết tắt, tối đa 32 ký tự; không trùng CLB khác (không phân biệt hoa thường), chuỗi rỗng là chưa có
   * @example "HNI"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CLUB_SHORT_NAME_MAX_LENGTH)
  short_name?: string;

  /**
   * Thành phố, tối đa 100 ký tự
   * @example "Hà Nội"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  city?: string;

  /**
   * Người liên hệ, tối đa 100 ký tự
   * @example "Nguyễn Văn A"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  contact_name?: string;

  /**
   * Số điện thoại liên hệ, tối đa 20 ký tự
   * @example "0912345678"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  contact_phone?: string;

  /**
   * Email liên hệ (không phải tài khoản đăng nhập); chuỗi rỗng là chưa có
   * @example "clb.hanoi@example.vn"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email?: string;
}
