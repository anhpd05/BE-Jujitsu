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

export const HTTPS_URL_PATTERN = /^https:\/\/\S+$/;
export const BANNER_LINK_MESSAGE =
  'link_url phải là link https:// hoặc một trong /giai/:id, /vdv/:id, /cua-hang, /video';

// Dữ liệu BTC gửi khi thêm banner; bắt buộc `title` và `image_url`.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào trường không nhận null sẽ thành lỗi 500.
export class CreateBannerDto {
  /**
   * Tiêu đề (CMS và mô tả ảnh cho người đọc màn hình), 1–255 ký tự
   * @example "Giải vô địch toàn quốc 2027"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, BANNER_TITLE_MAX_LENGTH)
  title!: string;

  /**
   * Link ảnh https (ảnh tải lên Cloudinary với kind=banner), tối đa 500 ký tự
   * @example "https://res.cloudinary.com/demo/image/upload/v1/vimma/banners/abc.jpg"
   */
  @Transform(trimStringField)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  @Matches(HTTPS_URL_PATTERN, { message: 'image_url phải là link https://' })
  image_url!: string;

  /**
   * Bấm banner thì mở link này; null hoặc không gửi là banner không bấm được
   * @example "/giai/9"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(BANNER_LINK_MAX_LENGTH)
  @Matches(BANNER_LINK_PATTERN, { message: BANNER_LINK_MESSAGE })
  link_url?: string | null;

  /**
   * Đang hiện trên app/web; không gửi là true
   * @example true
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /**
   * Bắt đầu hiện từ lúc này (ISO 8601); null hoặc không gửi là hiện ngay
   * @example "2027-03-01T00:00:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  starts_at?: string | null;

  /**
   * Thôi hiện từ lúc này (ISO 8601), phải sau starts_at; null hoặc không gửi là không hết hạn
   * @example "2027-03-31T23:59:59+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  ends_at?: string | null;

  /**
   * Vị trí hiển thị tính từ 1; không gửi thì xếp cuối
   * @example 1
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  position?: number;
}
