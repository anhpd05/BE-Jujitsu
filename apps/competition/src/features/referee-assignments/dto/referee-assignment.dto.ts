import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Query lấy màn phân công của một ngày.
export class GetAssignmentQueryDto {
  /**
   * Ngày thi đấu của giải, bắt đầu từ 1
   * @example 1
   */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  day!: number;
}

// Bốc thăm giám định tại trận.
export class DrawJudgesDto {
  /**
   * Trọng tài đài BTC đã chọn (id trọng tài của giải)
   * @example 4
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  referee_id!: number;
}
