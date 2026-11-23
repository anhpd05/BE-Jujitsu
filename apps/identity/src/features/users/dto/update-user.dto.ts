import { IsIn, IsString, Length, Matches, ValidateIf } from 'class-validator';
import { ACCOUNT_STATUSES, type AccountStatus } from '../entities/user.entity';

// Trường admin được sửa trên fan; không gửi trường nào thì controller trả 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateUserDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 100)
  full_name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ACCOUNT_STATUSES)
  status?: AccountStatus;
}
