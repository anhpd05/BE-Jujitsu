import { IsInt, Min } from 'class-validator';

// Thêm một võ sĩ PRO vào bảng xếp hạng (0 điểm, cuối bảng).
export class AddProRankRowDto {
  /**
   * Id võ sĩ PRO
   * @example 1
   */
  @IsInt()
  @Min(1)
  fighter_id!: number;
}
