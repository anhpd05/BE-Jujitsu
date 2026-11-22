import { IsString, Length, Matches, ValidateIf } from 'class-validator';

// ValidateIf thay cho @IsOptional: @IsOptional cho cả null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateMeDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 100)
  full_name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;
}
