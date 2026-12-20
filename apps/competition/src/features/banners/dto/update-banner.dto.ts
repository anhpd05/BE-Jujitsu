import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  BANNER_LINK_MAX_LENGTH,
  BANNER_LINK_PATTERN,
  BANNER_TITLE_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { BANNER_LINK_MESSAGE, HTTPS_URL_PATTERN } from './create-banner.dto';

// Trường BTC được sửa trên banner (gồm bật/tắt và vị trí); không gửi trường nào thì service trả 400 EMPTY_UPDATE.
// null ở link_url, starts_at, ends_at là xóa giá trị.
export class UpdateBannerDto {
  /**
   * Tiêu đề mới, 1–255 ký tự
   * @example "Giải vô địch toàn quốc 2027"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, BANNER_TITLE_MAX_LENGTH)
  title?: string;

  /**
   * Link ảnh https mới
   * @example "https://res.cloudinary.com/demo/image/upload/v1/vimma/banners/abc.jpg"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  @Matches(HTTPS_URL_PATTERN, { message: 'image_url phải là link https://' })
  image_url?: string;

  /**
   * Link khi bấm banner; null là bỏ link
   * @example "/cua-hang"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(BANNER_LINK_MAX_LENGTH)
  @Matches(BANNER_LINK_PATTERN, { message: BANNER_LINK_MESSAGE })
  link_url?: string | null;

  /**
   * Bật/tắt hiện trên app/web
   * @example false
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /**
   * Bắt đầu hiện (ISO 8601); null là hiện ngay
   * @example "2027-03-01T00:00:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  starts_at?: string | null;

  /**
   * Thôi hiện (ISO 8601); null là không hết hạn
   * @example "2027-03-31T23:59:59+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  ends_at?: string | null;

  /**
   * Vị trí hiển thị mới tính từ 1; lớn hơn số banner thì về cuối
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  position?: number;
}
