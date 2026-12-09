import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_ROUND, PG_INT_MAX } from '../../../common/constants';

// Tham số đường dẫn của lệnh lưu phiếu một hiệp: /matches/:id/rounds/:round.
export class MatchRoundParamsDto {
  /** Id trận; giới hạn trên là số nguyên lớn nhất Postgres lưu được. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  id!: number;

  /** Số hiệp (tính cả hiệp phụ), 1–20. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ROUND)
  round!: number;
}
