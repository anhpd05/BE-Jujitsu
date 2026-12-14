import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { PRO_EVENT_STATUSES, type ProEventStatus } from '../types/pro.types';

// Giờ bắt đầu event theo giờ Việt Nam, không có múi giờ.
const LOCAL_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Toàn bộ trường của một event PRO; dùng cho cả thêm và sửa. Thẻ đấu sửa qua route bouts riêng.
export class SaveProEventDto {
  /**
   * Tên event
   * @example "VIMMA Fight Night 12"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Id hệ thống giải
   * @example 1
   */
  @IsInt()
  @Min(1)
  league_id!: number;

  /**
   * Giờ bắt đầu theo giờ Việt Nam, dạng YYYY-MM-DDTHH:mm
   * @example "2026-12-05T19:00"
   */
  @IsString()
  @Matches(LOCAL_DATE_TIME_PATTERN)
  start!: string;

  /**
   * Địa điểm
   * @example "NTĐ Quần Ngựa"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  venue!: string;

  /**
   * Trạng thái: UPCOMING, LIVE, ENDED
   * @example "UPCOMING"
   */
  @IsIn(PRO_EVENT_STATUSES)
  status!: ProEventStatus;

  /**
   * URL ảnh poster, tối đa 500 ký tự; không gửi = giữ ảnh cũ, null = gỡ ảnh
   * @example "https://res.cloudinary.com/demo/image/upload/v1/vimma/pro/events/poster.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  poster_url?: string | null;
}
