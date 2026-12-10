import { Type } from 'class-transformer';
import { IsInt, Matches, Max, Min } from 'class-validator';
import { MAX_COMPETITION_DAY } from '../../../common/constants';

// Query màn chọn sàn: giải và ngày thi đấu.
export class MatsQueryDto {
  /** Id giải dạng chuỗi số (FE giữ id là chuỗi), ví dụ "10". */
  @Matches(/^[1-9]\d{0,9}$/, { message: 'eventId phải là chuỗi số dương' })
  eventId!: string;

  /** Ngày thi đấu thứ mấy của giải, từ 1 (tối đa 366). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_COMPETITION_DAY)
  day!: number;
}
