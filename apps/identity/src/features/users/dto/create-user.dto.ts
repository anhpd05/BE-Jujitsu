import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { MaxUtf8Bytes, normalizeEmailField } from '../../../common/validators';

// Dữ liệu tạo fan: dùng cho đăng ký (RegisterDto kế thừa) và admin tạo fan.
export class CreateUserDto {
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Không trim mật khẩu: khoảng trắng là một phần mật khẩu.
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72)
  password!: string;

  @IsString()
  @Length(1, 100)
  full_name!: string;

  @IsOptional()
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone không hợp lệ' })
  phone?: string;
}
