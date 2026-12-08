import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  CCCD_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { IsBirthDate, trimStringField } from '../../../common/validators';
import {
  ATHLETE_GENDERS,
  type AthleteGender,
} from '../../athletes/entities/athlete.entity';

// Sửa bản chụp hồ sơ VĐV của riêng giải này (hồ sơ gốc giữ nguyên); chỉ hồ sơ đã duyệt. Trường không gửi giữ giá trị
// đang có trong bản chụp. null chỉ hợp lệ với dob và 3 trường ảnh (xóa giá trị).
export class UpdateRegistrationSnapshotDto {
  /**
   * Họ tên, 1–255 ký tự
   * @example "Trần Thị Thử"
   */
  @Transform(trimStringField)
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  full_name!: string;

  /** Giới tính: M (nam) hoặc F (nữ) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ATHLETE_GENDERS)
  gender?: AthleteGender;

  /**
   * Ngày sinh YYYY-MM-DD; null là xóa ngày sinh
   * @example "2008-05-17"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsBirthDate()
  dob?: string | null;

  /**
   * Số CCCD, tối đa 20 ký tự; chuỗi rỗng là xóa số
   * @example "001208000001"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CCCD_MAX_LENGTH)
  cccd?: string;

  /**
   * Địa chỉ ảnh CCCD mặt trước; null là xóa ảnh
   * @example "https://example.vn/cccd-truoc.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_front_url?: string | null;

  /**
   * Địa chỉ ảnh CCCD mặt sau; null là xóa ảnh
   * @example "https://example.vn/cccd-sau.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_back_url?: string | null;

  /**
   * Địa chỉ ảnh 3x4; null là xóa ảnh
   * @example "https://example.vn/avatar.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  avatar_url?: string | null;
}
