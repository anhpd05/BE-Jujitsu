import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  BULK_CATEGORY_MAX_ROWS,
  MAX_CATEGORY_AGE,
  PG_INT_MAX,
} from '../../../common/constants';
import {
  BRACKET_TYPES,
  CATEGORY_GENDERS,
  CATEGORY_TYPES,
  type BracketType,
  type CategoryGender,
  type CategoryType,
} from '../entities/category.entity';
import { BulkCategoryRowDto } from './bulk-category-row.dto';

// Dữ liệu tạo hạng mục hàng loạt cho một giải: phần chung của cả lô và danh sách dòng (mỗi dòng một hạng cân).
// Dòng nào lỗi (vd. trùng tên) thì chỉ dòng đó bị bỏ và nằm trong `failed` của response, các dòng khác vẫn được tạo.
export class BulkCreateCategoriesDto {
  /**
   * Id loại hình thi đấu (phải đang bật)
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  discipline_id!: number;

  /** Giới tính của cả lô: M, F; không gửi hoặc null là hỗn hợp */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(CATEGORY_GENDERS)
  gender?: CategoryGender | null;

  /**
   * Tuổi tối thiểu, 0–120; không gửi hoặc null là không giới hạn
   * @example 18
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CATEGORY_AGE)
  age_min?: number | null;

  /**
   * Tuổi tối đa, 0–120, không nhỏ hơn tuổi tối thiểu; không gửi hoặc null là không giới hạn
   * @example 35
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CATEGORY_AGE)
  age_max?: number | null;

  /** Hình thức: INDIVIDUAL (cá nhân, mặc định) hoặc TEAM (đồng đội) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(CATEGORY_TYPES)
  type?: CategoryType;

  /** Thể thức sơ đồ: SINGLE_ELIMINATION (loại trực tiếp, mặc định) hoặc ROUND_ROBIN (vòng tròn) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(BRACKET_TYPES)
  bracket_type?: BracketType;

  /**
   * Số VĐV tối đa mỗi hạng mục; không gửi hoặc null là không giới hạn (hiện chỉ lưu, chưa chặn đăng ký)
   * @example 16
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  max_participants?: number | null;

  /** Danh sách dòng, 1–100 dòng */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_CATEGORY_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => BulkCategoryRowDto)
  rows!: BulkCategoryRowDto[];
}
