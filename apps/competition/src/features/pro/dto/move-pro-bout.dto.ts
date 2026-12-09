import { IsIn } from 'class-validator';

// Đổi chỗ một trận với trận ngay trước (-1) hoặc ngay sau (1) trên thẻ đấu.
export class MoveProBoutDto {
  /**
   * -1 lên trên, 1 xuống dưới
   * @example -1
   */
  @IsIn([-1, 1])
  dir!: -1 | 1;
}
