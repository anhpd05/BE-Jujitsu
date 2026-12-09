import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  LEVEL_MAX_LENGTH,
  MIN_BIRTH_YEAR,
  NAME_MAX_LENGTH,
  NATIONALITY_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Dữ liệu BTC gửi khi thêm hồ sơ trọng tài; chỉ `name` bắt buộc.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class CreateRefereeDto {
  /**
   * Họ tên, 1–255 ký tự
   * @example "Nguyễn Văn Trọng"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Hạng trọng tài, tối đa 50 ký tự; không gửi thì lưu chuỗi rỗng
   * @example "Quốc gia"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(LEVEL_MAX_LENGTH)
  level?: string;

  /**
   * Quốc tịch, tối đa 50 ký tự; không gửi thì lưu chuỗi rỗng
   * @example "Việt Nam"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NATIONALITY_MAX_LENGTH)
  nationality?: string;

  /**
   * Năm sinh (từ 1900 đến năm nay); null hoặc không gửi là chưa có
   * @example 1985
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(MIN_BIRTH_YEAR)
  @Max(new Date().getUTCFullYear())
  birth_year?: number | null;

  /**
   * Id CLB (đơn vị) của trọng tài; null hoặc không gửi là chưa có đơn vị
   * @example 3
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  club_id?: number | null;
}
