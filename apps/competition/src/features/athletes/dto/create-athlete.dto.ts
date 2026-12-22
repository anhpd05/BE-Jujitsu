import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CCCD_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { IsBirthDate, trimStringField } from '../../../common/validators';
import {
  ATHLETE_GENDERS,
  type AthleteGender,
} from '../entities/athlete.entity';

// Dữ liệu BTC gửi khi thêm VĐV; chỉ `club_id`, `full_name`, `gender` bắt buộc.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
// Trường cho phép null (dob, ảnh) thì ValidateIf bỏ qua cả undefined và null.
export class CreateAthleteDto {
  /**
   * Id CLB của VĐV; không đổi được sau khi tạo
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  club_id!: number;

  /**
   * Họ tên, 1–255 ký tự
   * @example "Trần Thị Thử"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  full_name!: string;

  /** Giới tính: M (nam) hoặc F (nữ) */
  @IsIn(ATHLETE_GENDERS)
  gender!: AthleteGender;

  /**
   * Ngày sinh YYYY-MM-DD, từ năm 1900 đến hôm nay; không gửi hoặc null là chưa có
   * @example "2008-05-17"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsBirthDate()
  dob?: string | null;

  /**
   * Số CCCD, tối đa 20 ký tự, không kiểm định dạng; không gửi là chưa có
   * @example "001208000001"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CCCD_MAX_LENGTH)
  cccd?: string;

  /**
   * Địa chỉ ảnh CCCD mặt trước (secure_url Cloudinary), tối đa 500 ký tự; ảnh riêng tư được bỏ chữ ký trước khi lưu
   * @example "https://example.vn/cccd-truoc.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_front_url?: string | null;

  /**
   * Địa chỉ ảnh CCCD mặt sau, tối đa 500 ký tự
   * @example "https://example.vn/cccd-sau.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  cccd_back_url?: string | null;

  /**
   * Địa chỉ ảnh 3x4, tối đa 500 ký tự
   * @example "https://example.vn/avatar.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  avatar_url?: string | null;

  /** Đang hoạt động (mặc định true); false = ngừng hoạt động, vẫn giữ hồ sơ */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;
}
