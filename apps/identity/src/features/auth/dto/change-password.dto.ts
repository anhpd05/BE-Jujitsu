import { IsString, Length, MinLength } from 'class-validator';
import { MaxUtf8Bytes } from '../../../common/validators';

// Admin đổi mật khẩu của chính mình. Ô "nhập lại mật khẩu mới" chỉ kiểm ở FE, không gửi lên.
export class ChangePasswordDto {
  /**
   * Mật khẩu hiện tại
   * @example "12345678"
   */
  // Không kiểm 72 byte ở đây (giống LoginDto): quá dài thì AuthService coi như sai mật khẩu hiện tại.
  @IsString()
  @Length(1, 200)
  current!: string;

  /**
   * Mật khẩu mới, ít nhất 8 ký tự, tối đa 72 byte
   * @example "87654321"
   */
  // Không trim mật khẩu: khoảng trắng là một phần mật khẩu.
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72)
  next!: string;
}
