import { IsInt, Matches, Max, Min } from 'class-validator';
import { MAX_COMPETITION_DAYS } from '../../../common/constants';

// Một ngày thi đấu trong bảng xếp sàn. Ngày lịch phải có thật và không trùng ngày khác (service kiểm, 400 DAYS_INVALID).
export class ScheduleDayDto {
  /**
   * Ngày thứ mấy của giải, từ 1
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(MAX_COMPETITION_DAYS)
  day!: number;

  /**
   * Ngày lịch dạng YYYY-MM-DD
   * @example "2026-12-20"
   */
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
}
