import { IsString, Length, Matches, ValidateIf } from 'class-validator';

// ValidateIf thay cho @IsOptional: @IsOptional cho cả null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateMeDto {
  /**
   * Họ tên mới, 1–100 ký tự
   * @example "Nguyễn Văn B"
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 100)
  full_name?: string;

  /**
   * Số điện thoại mới: 8–15 chữ số, có thể có dấu + ở đầu
   * @example "0987654321"
   */
  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;
}
