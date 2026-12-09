import { IsIn, ValidateIf } from 'class-validator';
import {
  BOUT_METHODS,
  BOUT_WINNERS,
  type BoutMethod,
  type BoutWinner,
} from '../types/pro.types';

// Ghi kết quả trận; winner và method cùng null để xóa kết quả. Hòa phải đi với hình thức DRAW (service kiểm).
export class SetProBoutResultDto {
  /**
   * Góc thắng: RED, BLUE, DRAW; null = xóa kết quả
   * @example "RED"
   */
  @ValidateIf((_, value) => value !== null)
  @IsIn(BOUT_WINNERS)
  winner!: BoutWinner | null;

  /**
   * Hình thức: DECISION, SUBMISSION, KO, TKO, DRAW; null = xóa kết quả
   * @example "SUBMISSION"
   */
  @ValidateIf((_, value) => value !== null)
  @IsIn(BOUT_METHODS)
  method!: BoutMethod | null;
}
