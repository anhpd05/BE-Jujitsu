import { IsString, Length, Matches } from 'class-validator';
import { ROLE_CODE_MAX_LENGTH } from '@org/guards/auth.model';

// Dữ liệu SUPER_ADMIN tạo role tùy biến.
export class CreateRoleDto {
  /**
   * Mã role, không đổi được sau khi tạo
   * @example "CAN_DO"
   */
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message: 'code chỉ gồm chữ in hoa, số, gạch dưới, bắt đầu bằng chữ',
  })
  @Length(2, ROLE_CODE_MAX_LENGTH)
  code!: string;

  /**
   * Tên hiển thị của role, 1–100 ký tự
   * @example "Nhân viên cân"
   */
  @IsString()
  @Length(1, 100)
  name!: string;
}
