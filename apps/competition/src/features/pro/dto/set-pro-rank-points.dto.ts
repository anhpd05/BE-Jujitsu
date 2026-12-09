import { IsInt, Max, Min } from 'class-validator';
import { PRO_MAX_POINTS } from '../../../common/constants';

// Đặt tay điểm của một dòng bảng xếp hạng.
export class SetProRankPointsDto {
  /**
   * Điểm, số nguyên không âm
   * @example 1840
   */
  @IsInt()
  @Min(0)
  @Max(PRO_MAX_POINTS)
  points!: number;
}
