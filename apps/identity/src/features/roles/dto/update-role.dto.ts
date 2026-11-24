import { IsString, Length } from 'class-validator';

// Dữ liệu đổi tên role tùy biến (role hệ thống không đổi tên được).
export class UpdateRoleDto {
  /**
   * Tên hiển thị mới của role, 1–100 ký tự
   * @example "Nhân viên cân"
   */
  @IsString()
  @Length(1, 100)
  name!: string;
}
