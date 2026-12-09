import { IsBoolean } from 'class-validator';

// Công khai hoặc gỡ công khai một bảng xếp hạng.
export class PublishProRankTableDto {
  /** true = công khai, false = gỡ */
  @IsBoolean()
  published!: boolean;
}
