import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { normalizeEmailField } from '../../../common/validators';

export class LoginDto {
  /**
   * Email đã đăng ký
   * @example "user@gmail.com"
   */
  @Transform(normalizeEmailField)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /**
   * Mật khẩu
   * @example "12345678"
   */
  // Không kiểm 72 byte ở đây: nói "mật khẩu quá dài" là lộ thông tin; AuthService coi như sai mật khẩu.
  @IsString()
  @Length(1, 200)
  password!: string;
}
