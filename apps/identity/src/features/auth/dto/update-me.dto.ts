import {
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { AVATAR_URL_MAX_LENGTH } from '../../../common/constants';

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

  /**
   * secure_url Cloudinary trả sau khi tải ảnh bằng chữ ký của POST /me/avatar/signature; null là xóa ảnh
   * @example "https://res.cloudinary.com/demo/image/upload/v1700000000/vimma/users/avatar/us_1.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(AVATAR_URL_MAX_LENGTH)
  avatar_url?: string | null;
}
