import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';
import {
  MEDAL_DECISIONS,
  type MedalDecision,
} from '../entities/medal-adjustment.entity';

// Số dòng tối đa một lần lưu: một hạng mục không có nhiều VĐV hơn thế.
const MEDAL_ROWS_MAX = 256;
// Điểm BTC nằm trong smallint của Postgres.
const BTC_POINTS_MAX = 9999;

// Điều chỉnh huy chương của một hồ sơ trong hạng mục.
export class MedalAdjustmentRowDto {
  /**
   * Id hồ sơ đăng ký của VĐV trong hạng mục
   * @example 42
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  registration_id!: number;

  /**
   * false: không xét huy chương, ô huy chương của VĐV để trống
   * @example true
   */
  @IsBoolean()
  eligible!: boolean;

  /**
   * Điểm BTC để xếp lại hạng nội dung vòng tròn; null là theo kết quả thi đấu
   * @example 12
   */
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(BTC_POINTS_MAX)
  btc_points!: number | null;

  /**
   * NONE: không trao huy chương; WAIVED: miễn trừ quy định bỏ cuộc; null: theo kết quả thi đấu
   * @example null
   */
  @ValidateIf((_, value) => value !== null)
  @IsIn(MEDAL_DECISIONS)
  decision!: MedalDecision | null;
}

// Toàn bộ điều chỉnh của một hạng mục; lưu là ghi đè các điều chỉnh cũ.
export class SaveMedalAdjustmentsDto {
  @IsArray()
  @ArrayMaxSize(MEDAL_ROWS_MAX)
  @ValidateNested({ each: true })
  @Type(() => MedalAdjustmentRowDto)
  rows!: MedalAdjustmentRowDto[];
}
