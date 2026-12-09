import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Tham số đường dẫn :eventId của route tra phiếu.
export class ScoreLookupParamsDto {
  /** Id giải; giới hạn trên là số nguyên lớn nhất Postgres lưu được. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  eventId!: number;
}
