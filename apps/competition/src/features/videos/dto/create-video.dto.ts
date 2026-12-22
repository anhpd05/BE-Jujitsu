import { Transform } from 'class-transformer';
import {
  IsBoolean,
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
  PG_INT_MAX,
  VIDEO_CATEGORY_MAX_LENGTH,
  VIDEO_TITLE_MAX_LENGTH,
  VIDEO_URL_MAX_LENGTH,
  YOUTUBE_URL_PATTERN,
} from '../../../common/constants';
import { parseIdField, trimStringField } from '../../../common/validators';

// Thứ tự hiển thị lớn nhất nhập được.
export const VIDEO_MAX_DISPLAY_ORDER = 100_000;

// Dữ liệu BTC gửi khi thêm video; bắt buộc `url` (YouTube) và `title`.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào trường không nhận null sẽ thành lỗi 500.
export class CreateVideoDto {
  /**
   * Link YouTube, dạng https://www.youtube.com/watch?v=... hoặc https://youtu.be/...
   * @example "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
   */
  @Transform(trimStringField)
  @IsString()
  @MaxLength(VIDEO_URL_MAX_LENGTH)
  @Matches(YOUTUBE_URL_PATTERN, { message: 'url phải là link YouTube hợp lệ' })
  url!: string;

  /**
   * Tiêu đề, 1–255 ký tự
   * @example "Highlight chung kết hạng 62kg"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, VIDEO_TITLE_MAX_LENGTH)
  title!: string;

  /**
   * Nhóm video, tối đa 50 ký tự; không gửi thì lưu chuỗi rỗng
   * @example "Highlight"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(VIDEO_CATEGORY_MAX_LENGTH)
  category?: string;

  /**
   * Thứ tự hiển thị (nhỏ trước), 0–100000; không gửi là 0
   * @example 1
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(VIDEO_MAX_DISPLAY_ORDER)
  display_order?: number;

  /**
   * Video nổi bật; không gửi là false
   * @example false
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_featured?: boolean;

  /**
   * Đang hiện trên app; không gửi là true
   * @example true
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /**
   * Id giải gắn với video; null hoặc không gửi là không gắn
   * @example 9
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  event_id?: number | null;

  /**
   * Id VĐV gắn với video; null hoặc không gửi là không gắn
   * @example 12
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id?: number | null;

  /**
   * Id trận gắn với video, phải thuộc giải đã gắn (chưa gắn giải thì lấy giải của trận); null hoặc không gửi là không gắn
   * @example 351
   */
  @Transform(parseIdField)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  match_id?: number | null;
}
