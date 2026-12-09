import { Transform } from 'class-transformer';
import {
  IsBoolean,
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
  NAME_MAX_LENGTH,
  NATIONALITY_MAX_LENGTH,
  PG_INT_MAX,
  REFEREE_NOTE_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Trường BTC được sửa trên bản chụp trọng tài của một giải (không đụng hồ sơ gốc); không gửi trường nào thì 400
// EMPTY_UPDATE.
export class UpdateEventRefereeDto {
  /**
   * Họ tên dùng trong giải, 1–255 ký tự
   * @example "Nguyễn Văn Trọng"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /**
   * Hạng trọng tài, tối đa 50 ký tự
   * @example "Quốc gia"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(LEVEL_MAX_LENGTH)
  level?: string;

  /**
   * Quốc tịch, tối đa 50 ký tự
   * @example "Việt Nam"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NATIONALITY_MAX_LENGTH)
  nationality?: string;

  /**
   * Id CLB (đơn vị) dùng trong giải; null để bỏ đơn vị
   * @example 3
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  club_id?: number | null;

  /**
   * Trọng tài trung lập
   * @example true
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_neutral?: boolean;

  /**
   * Ghi chú, tối đa 255 ký tự
   * @example "Chỉ trực ngày 2"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(REFEREE_NOTE_MAX_LENGTH)
  note?: string;
}
