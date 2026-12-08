import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MATCH_DESCRIPTION_MAX_LENGTH,
  MAX_FINISH_ROUND,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import {
  CORNERS,
  type Corner,
  MATCH_RESULT_TYPES,
  type MatchResultType,
} from '../entities/match.entity';

// Kết quả chính thức BTC ghi (hoặc sửa) cho một trận. Luôn có góc thắng: không có hòa, không có "không kết quả".
// Trường kết quả khác không gửi hoặc gửi null là để trống.
export class RecordMatchResultDto {
  /**
   * Góc thắng: RED (đỏ) hoặc BLUE (xanh)
   * @example "RED"
   */
  @IsIn(CORNERS)
  win_corner!: Corner;

  /**
   * Cách thắng: KO, TKO, SUBMISSION, DECISION, WALKOVER; null là chưa ghi
   * @example "SUBMISSION"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(MATCH_RESULT_TYPES)
  result_type?: MatchResultType | null;

  /**
   * Hiệp kết thúc trận (tính cả hiệp phụ), 1–20; null là chưa ghi
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_FINISH_ROUND)
  finish_round?: number | null;

  /**
   * Thời điểm kết thúc trong hiệp, dạng M:SS hoặc MM:SS; null là chưa ghi
   * @example "1:45"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^\d{1,2}:\d{2}$/)
  finish_time?: string | null;

  /**
   * Mô tả cách thắng, tối đa 1000 ký tự; null là để trống
   * @example "Khóa tay ở phút cuối hiệp 2"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(MATCH_DESCRIPTION_MAX_LENGTH)
  description?: string | null;
}
