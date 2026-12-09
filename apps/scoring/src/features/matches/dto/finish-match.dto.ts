import { Type } from 'class-transformer';
import type {
  ScoringCorner,
  ScoringResultType,
} from '@org/messaging/scoring-competition.contract';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  MATCH_DESCRIPTION_MAX_LENGTH,
  MAX_ROUND,
  OPEN_ID_MAX_LENGTH,
} from '../../../common/constants';
import type { IMatchResult } from '../types/matches.types';
import { MatchSnapshotDto } from './match-snapshot.dto';

// Body lệnh chốt trận. Mọi trường kết quả phải có mặt: để trống thì gửi null, thiếu hẳn trường là sai khuôn.
export class FinishMatchDto implements IMatchResult {
  /**
   * Mã lần mở trận hiện hành, 1–64 ký tự
   * @example "open-20261209-0001"
   */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;

  /**
   * Góc thắng: RED (đỏ) hoặc BLUE (xanh)
   * @example "RED"
   */
  @IsIn(['RED', 'BLUE'])
  winCorner!: ScoringCorner;

  /**
   * Cách thắng: KO, TKO, SUBMISSION, DECISION, WALKOVER; null là không ghi
   * @example "DECISION"
   */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsIn(['KO', 'TKO', 'SUBMISSION', 'DECISION', 'WALKOVER'])
  resultType!: ScoringResultType | null;

  /**
   * Hiệp kết thúc trận (tính cả hiệp phụ), 1–20; null là không ghi
   * @example 3
   */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_ROUND)
  finishRound!: number | null;

  /**
   * Thời điểm kết thúc trong hiệp, dạng M:SS hoặc MM:SS; null là không ghi
   * @example "1:45"
   */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^\d{1,2}:\d{2}$/)
  finishTime!: string | null;

  /**
   * Mô tả cách thắng, tối đa 1000 ký tự; null là để trống
   * @example "Thắng điểm sau 3 hiệp"
   */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(MATCH_DESCRIPTION_MAX_LENGTH)
  description!: string | null;

  /** Thông tin trận lấy từ gói ngày (dùng khi trận chưa có hồ sơ ở scoring). */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => MatchSnapshotDto)
  match!: MatchSnapshotDto;
}
