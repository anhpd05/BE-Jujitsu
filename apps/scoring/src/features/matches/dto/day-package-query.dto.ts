import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Query lấy gói ngày thi đấu cho laptop sân.
export class DayPackageQueryDto {
  /** Id giải; giới hạn trên là số nguyên lớn nhất Postgres lưu được. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  eventId!: number;

  /** Ngày thi đấu thứ mấy của giải, từ 1 (tối đa 366). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(366)
  day!: number;
}
