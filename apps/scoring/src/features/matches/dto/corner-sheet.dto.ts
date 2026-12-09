import { IsInt, Max, Min } from 'class-validator';
import { MAX_SCORE_FIELD, MAX_WARNINGS } from '../../../common/constants';
import type { ICornerSheet } from '../types/matches.types';

// Điểm thô của một góc trên phiếu một giám định, đúng tên trường của lõi chấm TTTTC.
export class CornerSheetDto implements ICornerSheet {
  /** Số lần ra ngoài sàn (out of bound); từ 3 lần thì điểm thắng hiệp về 0. Số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  out_of_bound!: number;

  /** Điểm trừ (minus point); từ 2 thì điểm thắng hiệp về 0. Số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  minus_point!: number;

  /** Số lần được 2 điểm (mỗi lần tính 2 điểm kỹ thuật). Số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  plus_2point!: number;

  /** Điểm ném (takedown), số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  takedown!: number;

  /** Điểm đòn đánh (striking), số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  striking!: number;

  /** Điểm kết thúc (finishes), số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  finishes!: number;

  /** Số cảnh cáo, số nguyên 0–3 (luật TTTTC). */
  @IsInt()
  @Min(0)
  @Max(MAX_WARNINGS)
  warning!: number;

  /** Tổng điểm kỹ thuật của hiệp (technical = 2 x plus_2point + takedown + striking), 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  technical!: number;

  /** Điểm thắng hiệp (winning, thường 10/9/8/7), số nguyên 0–999. */
  @IsInt()
  @Min(0)
  @Max(MAX_SCORE_FIELD)
  winning!: number;
}
