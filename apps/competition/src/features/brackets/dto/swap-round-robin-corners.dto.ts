import { ArrayMinSize, IsArray, IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// BTC đổi góc đỏ ↔ xanh của các trận vòng tròn chưa đấu.
export class SwapRoundRobinCornersDto {
  /**
   * Id các trận vòng tròn của hạng mục, ở trạng thái chờ đấu
   * @example [101, 102]
   */
  @IsArray()
  @ArrayMinSize(1)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(PG_INT_MAX, { each: true })
  match_ids!: number[];
}
