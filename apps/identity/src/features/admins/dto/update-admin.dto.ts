import { IsIn, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';
import {
  ACCOUNT_STATUSES,
  type AccountStatus,
} from '../../users/entities/user.entity';

// Trường SUPER_ADMIN được sửa trên tài khoản admin; không gửi trường nào thì controller trả 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateAdminDto {
  /**
   * Id role mới gán cho tài khoản; không nhận role SUPER_ADMIN
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  role_id?: number;

  /** ACTIVE hoặc LOCKED; LOCKED thì không đăng nhập, không làm mới token được */
  // Không đặt @example: mẫu ACTIVE làm Execute trên Swagger mở khóa luôn admin đang bị khóa.
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ACCOUNT_STATUSES)
  status?: AccountStatus;
}
