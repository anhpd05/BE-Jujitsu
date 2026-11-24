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

// Trường BTC được sửa trên CLB; không gửi trường nào thì service trả 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateClubDto {
  /**
   * Tên CLB mới, 1–255 ký tự
   * @example "CLB Jujitsu Hà Nội 2"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /**
   * Tên viết tắt mới, tối đa 32 ký tự; chuỗi rỗng là bỏ tên viết tắt
   * @example "HNI"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CLUB_SHORT_NAME_MAX_LENGTH)
  short_name?: string;

  /**
   * Thành phố mới, tối đa 100 ký tự
   * @example "Hà Nội"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  city?: string;

  /**
   * Người liên hệ mới, tối đa 100 ký tự
   * @example "Trần Thị B"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  contact_name?: string;

  /**
   * Số điện thoại liên hệ mới, tối đa 20 ký tự
   * @example "0987654321"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  contact_phone?: string;

  /**
   * Email liên hệ mới; chuỗi rỗng là bỏ email
   * @example "clb.hanoi@example.vn"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email?: string;
}
