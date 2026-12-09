import { IsString, MaxLength } from 'class-validator';

// Query tra phiếu: số trận người dùng gõ ở CMS. Giữ dạng chuỗi để số trận sai dạng ("abc") vẫn tới service
// và nhận { state: 'notfound' } thay vì 400.
export class ScoreLookupQueryDto {
  /** Số trận cần tra; service chỉ nhận chuỗi toàn chữ số. */
  @IsString()
  @MaxLength(20)
  bout!: string;
}
