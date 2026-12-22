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
import { VIDEO_MAX_DISPLAY_ORDER } from './create-video.dto';

// Trường BTC được sửa trên video; không gửi trường nào thì service trả 400 EMPTY_UPDATE. null ở event_id, athlete_id,
// match_id là bỏ liên kết.
export class UpdateVideoDto {
  /**
   * Link YouTube mới
   * @example "https://youtu.be/dQw4w9WgXcQ"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(VIDEO_URL_MAX_LENGTH)
  @Matches(YOUTUBE_URL_PATTERN, { message: 'url phải là link YouTube hợp lệ' })
  url?: string;

  /**
   * Tiêu đề mới, 1–255 ký tự
   * @example "Highlight chung kết hạng 62kg"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, VIDEO_TITLE_MAX_LENGTH)
  title?: string;

  /**
   * Nhóm video, tối đa 50 ký tự; chuỗi rỗng là chưa phân nhóm
   * @example "Phỏng vấn"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(VIDEO_CATEGORY_MAX_LENGTH)
  category?: string;

  /**
   * Thứ tự hiển thị (nhỏ trước), 0–100000
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(VIDEO_MAX_DISPLAY_ORDER)
  display_order?: number;

  /**
   * Video nổi bật
   * @example true
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_featured?: boolean;

  /**
   * Đang hiện trên app
   * @example false
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /**
   * Id giải gắn với video; null là bỏ liên kết
   * @example 9
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  event_id?: number | null;

  /**
   * Id VĐV gắn với video; null là bỏ liên kết
   * @example 12
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id?: number | null;

  /**
   * Id trận gắn với video, phải thuộc giải đã gắn (chưa gắn giải thì lấy giải của trận); null là bỏ liên kết
   * @example 351
   */
  @Transform(parseIdField)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  match_id?: number | null;
}
