import { IsBoolean, IsInt, Min } from 'class-validator';

// Thêm một trận vào thẻ đấu: hai võ sĩ khác nhau, có phải main event không.
export class AddProBoutDto {
  /**
   * Id võ sĩ góc đỏ
   * @example 1
   */
  @IsInt()
  @Min(1)
  red_fighter_id!: number;

  /**
   * Id võ sĩ góc xanh
   * @example 2
   */
  @IsInt()
  @Min(1)
  blue_fighter_id!: number;

  /** Là main event (đứng cuối thẻ; main event cũ thành trận thường) */
  @IsBoolean()
  main_event!: boolean;
}
