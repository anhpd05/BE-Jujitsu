import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';
import { PG_INT_MAX, TEAM_MAX_MEMBERS } from '../../../common/constants';

// BTC đăng ký một đội vào hạng mục đồng đội: trưởng đội và các thành viên cùng CLB; mọi hồ sơ ở trạng thái PENDING.
export class CreateTeamRegistrationDto {
  /**
   * Id hạng mục đồng đội của giải
   * @example 2
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  category_id!: number;

  /**
   * Id VĐV trưởng đội
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  lead_athlete_id!: number;

  /**
   * Id các VĐV thành viên (không gồm trưởng đội, không trùng nhau), 1–20 người
   * @example [2]
   */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TEAM_MAX_MEMBERS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(PG_INT_MAX, { each: true })
  member_athlete_ids!: number[];
}
