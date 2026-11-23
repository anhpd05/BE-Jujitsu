import { IsIn, IsString, Length, Matches, ValidateIf } from 'class-validator';
import { ACCOUNT_STATUSES, type AccountStatus } from '../entities/user.entity';

// Trường admin được sửa trên fan; không gửi trường nào thì controller trả 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateUserDto {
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

  /** Trạng thái mới: ACTIVE (mở khóa) hoặc LOCKED (khóa) */
  // Không đặt @example: mẫu ACTIVE làm Execute trên Swagger mở khóa luôn fan đang bị khóa.
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ACCOUNT_STATUSES)
  status?: AccountStatus;
}
