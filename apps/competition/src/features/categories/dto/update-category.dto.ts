import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CODE_MAX_LENGTH,
  MAX_CATEGORY_AGE,
  NAME_MAX_LENGTH,
  PG_INT_MAX,
  WEIGHT_CLASS_MAX_LENGTH,
  WEIGHT_CLASS_PATTERN,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import {
  BRACKET_TYPES,
  CATEGORY_GENDERS,
  CATEGORY_TYPES,
  type BracketType,
  type CategoryGender,
  type CategoryType,
} from '../entities/category.entity';

// Trường BTC được sửa trên hạng mục; không có is_locked (dùng POST .../lock và .../unlock). Không gửi trường nào thì
// service trả 400 EMPTY_UPDATE. null chỉ hợp lệ với weight_class, gender, age_min, age_max, max_participants.
export class UpdateCategoryDto {
  /**
   * Tên hạng mục mới, 1–255 ký tự, không trùng hạng mục khác của giải
   * @example "Ne-Waza Nam 60kg O18"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /**
   * Mã ngắn mới, tối đa 50 ký tự
   * @example "NWM60"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CODE_MAX_LENGTH)
  code?: string;

  /**
   * Id loại hình mới (đang bật); không đổi được khi hạng mục đã khóa danh sách
   * @example 1
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  discipline_id?: number;

  /**
   * Hạng cân mới, số có thể có dấu + ở đầu ("60", "+94"); null là không chia cân
   * @example "62"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(WEIGHT_CLASS_MAX_LENGTH)
  @Matches(WEIGHT_CLASS_PATTERN, {
    message: 'weight_class phải là số, có thể có dấu + ở đầu, vd 60 hoặc +94',
  })
  weight_class?: string | null;

  /** Giới tính mới: M, F; null là hỗn hợp */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(CATEGORY_GENDERS)
  gender?: CategoryGender | null;

  /**
   * Tuổi tối thiểu mới, 0–120; null là không giới hạn
   * @example 18
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CATEGORY_AGE)
  age_min?: number | null;

  /**
   * Tuổi tối đa mới, 0–120, không nhỏ hơn tuổi tối thiểu; null là không giới hạn
   * @example 35
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CATEGORY_AGE)
  age_max?: number | null;

  /** Hình thức mới: INDIVIDUAL hoặc TEAM */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(CATEGORY_TYPES)
  type?: CategoryType;

  /** Thể thức sơ đồ mới: SINGLE_ELIMINATION hoặc ROUND_ROBIN */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(BRACKET_TYPES)
  bracket_type?: BracketType;

  /**
   * Số VĐV tối đa mới; null là không giới hạn
   * @example 16
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  max_participants?: number | null;
}
