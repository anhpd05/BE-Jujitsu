import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import {
  ANNOUNCEMENT_TYPES,
  type AnnouncementType,
} from '../schemas/announcement.schema';

// Dữ liệu BTC gửi khi đăng thông báo cho một giải; chỉ `title` bắt buộc, nhưng phải có nội dung chữ hoặc ảnh.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class CreateAnnouncementDto {
  /** Loại: SCHEDULE (lịch hoạt động), RESULT (kết quả), GENERAL (chung, mặc định), RULE (điều lệ) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ANNOUNCEMENT_TYPES)
  type?: AnnouncementType;

  /**
   * Tiêu đề, 1–200 ký tự; cũng là tiêu đề của thông báo đẩy
   * @example "Lịch cân ngày 14/03"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, ANNOUNCEMENT_TITLE_MAX_LENGTH)
  title!: string;

  /**
   * Nội dung chữ, tối đa 5000 ký tự; để trống được nếu có ảnh
   * @example "VĐV có mặt ở khu cân từ 7h00, mang CCCD."
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(ANNOUNCEMENT_BODY_MAX_LENGTH)
  body?: string;

  /**
   * Địa chỉ ảnh minh họa, tối đa 500 ký tự; null là không có ảnh
   * @example "https://example.vn/lich-can.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  image_url?: string | null;

  /**
   * Id VĐV gắn với thông báo; null là không gắn
   * @example 12
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id?: number | null;

  /**
   * Id trận gắn với thông báo, phải thuộc giải của thông báo; null là không gắn
   * @example 351
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  match_id?: number | null;

  /** Hiện cho fan ngay (mặc định true); false là lưu ẩn */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_visible?: boolean;

  /**
   * Vị trí hiển thị tính từ 1; không gửi thì xếp cuối danh sách
   * @example 1
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  position?: number;

  /** true = gửi thông báo đẩy tới người theo dõi giải ngay sau khi lưu (thông báo phải đang hiện, giải phải công khai) */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  send_push?: boolean;
}
