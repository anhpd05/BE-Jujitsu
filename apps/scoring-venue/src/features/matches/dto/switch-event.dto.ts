import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Body POST /event.
export class SwitchEventDto {
  /** Id giải bàn chọn ở màn Chọn sàn (số nguyên dương). */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  eventId!: number;
}
