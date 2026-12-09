import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MAX_COMPETITION_DAYS,
  MAX_DELAY_MINUTES,
  MAX_MATCH_MINUTES,
  MAX_MATCHES_PER_SLOT,
  MAX_REST_MINUTES,
  MAX_SLOT_DISPLAY_ORDER,
  PG_INT_MAX,
  SLOT_NAME_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Một sàn của bảng xếp sàn kèm hàng chờ nháp. Không gửi id (hoặc null) là sàn mới.
export class ScheduleSlotDto {
  /**
   * Id sàn đã có; không gửi hoặc null là sàn mới
   * @example 5
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  id?: number | null;

  /**
   * Tên sàn
   * @example "Sàn 1"
   */
  @Transform(trimStringField)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SLOT_NAME_MAX_LENGTH)
  name!: string;

  /**
   * Ngày thi đấu của sàn, phải có trong `days`
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(MAX_COMPETITION_DAYS)
  day!: number;

  /**
   * Giờ bắt đầu HH:MM
   * @example "08:00"
   */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  start_time!: string;

  /**
   * Phút dự kiến mỗi trận, 1–120
   * @example 6
   */
  @IsInt()
  @Min(1)
  @Max(MAX_MATCH_MINUTES)
  match_minutes!: number;

  /**
   * Phút nghỉ giữa hai trận liên tiếp, 0–120
   * @example 2
   */
  @IsInt()
  @Min(0)
  @Max(MAX_REST_MINUTES)
  rest_minutes!: number;

  /**
   * Phút trễ cộng vào giờ bắt đầu, 0–600
   * @example 0
   */
  @IsInt()
  @Min(0)
  @Max(MAX_DELAY_MINUTES)
  delay_minutes!: number;

  /**
   * Số trận tối đa, 1–500; không gửi hoặc null là không giới hạn
   * @example 40
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_MATCHES_PER_SLOT)
  max_matches?: number | null;

  /**
   * Thứ tự hiển thị trong ngày, 0–100, nhỏ đứng trước
   * @example 0
   */
  @IsInt()
  @Min(0)
  @Max(MAX_SLOT_DISPLAY_ORDER)
  display_order!: number;

  /**
   * Id trận theo thứ tự trong hàng chờ nháp
   * @example [101, 102]
   */
  @IsArray()
  @ArrayMaxSize(MAX_MATCHES_PER_SLOT)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(PG_INT_MAX, { each: true })
  queue!: number[];
}
