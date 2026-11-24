import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsString,
  Length,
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
} from '../entities/athlete.entity';

// Trường BTC được sửa trên VĐV; không có club_id: CLB không đổi sau khi tạo (gửi kèm thì 400).
// Không gửi trường nào thì service trả 400 EMPTY_UPDATE. null chỉ hợp lệ với dob và 3 trường ảnh (xóa giá trị).
export class UpdateAthleteDto {
  /**
   * Họ tên mới, 1–255 ký tự
   * @example "Trần Thị Thử"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  full_name?: string;

  /** Giới tính mới: M (nam) hoặc F (nữ) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ATHLETE_GENDERS)
  gender?: AthleteGender;

  /**
   * Ngày sinh mới YYYY-MM-DD; null là xóa ngày sinh
   * @example "2008-05-17"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsBirthDate()
  dob?: string | null;

  /**
   * Số CCCD mới, tối đa 20 ký tự; chuỗi rỗng là xóa số
   * @example "001208000001"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CCCD_MAX_LENGTH)
  cccd?: string;

  /**
   * Địa chỉ ảnh CCCD mặt trước mới; null là xóa ảnh
   * @example "https://example.vn/cccd-truoc.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_front_url?: string | null;

  /**
   * Địa chỉ ảnh CCCD mặt sau mới; null là xóa ảnh
   * @example "https://example.vn/cccd-sau.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_back_url?: string | null;

  /**
   * Địa chỉ ảnh 3x4 mới; null là xóa ảnh
   * @example "https://example.vn/avatar.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  avatar_url?: string | null;

  /** Đang hoạt động hay ngừng hoạt động */
  // Không đặt @example: mẫu false làm Execute trên Swagger tắt luôn VĐV.
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;
}
