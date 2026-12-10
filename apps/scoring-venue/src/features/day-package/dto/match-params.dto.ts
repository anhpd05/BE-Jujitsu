import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Tham số đường dẫn :id của các route theo trận.
export class MatchParamsDto {
  /** Id trận; giới hạn trên là số nguyên lớn nhất Postgres lưu được. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  id!: number;
}
