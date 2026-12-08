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

// Trường BTC được sửa trên hồ sơ trọng tài; không gửi trường nào thì service trả 400 EMPTY_UPDATE.
// null ở birth_year, club_id là xóa giá trị. Sửa hồ sơ không đổi bản chụp của các giải đã thêm.
export class UpdateRefereeDto {
  /**
   * Họ tên mới, 1–255 ký tự
   * @example "Nguyễn Văn Trọng"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /**
   * Hạng trọng tài, tối đa 50 ký tự; chuỗi rỗng là chưa có
   * @example "Quốc tế"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(LEVEL_MAX_LENGTH)
  level?: string;

  /**
   * Quốc tịch, tối đa 50 ký tự; chuỗi rỗng là chưa có
   * @example "Việt Nam"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NATIONALITY_MAX_LENGTH)
  nationality?: string;

  /**
   * Năm sinh (từ 1900 đến năm nay); null là xóa
   * @example 1985
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(MIN_BIRTH_YEAR)
  @Max(new Date().getUTCFullYear())
  birth_year?: number | null;

  /**
   * Id CLB (đơn vị) mới; null là bỏ đơn vị
   * @example 3
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  club_id?: number | null;
}
