import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  PG_INT_MAX,
  WEIGH_ENTRIES_MAX,
  WEIGH_KG_MAX,
  WEIGH_TIME_PATTERN,
} from '../../../common/constants';
import { WEIGH_STATUSES, type WeighStatus } from '../entities/weigh-in.entity';

// Một dòng cân sửa: trường không gửi là giữ nguyên, gửi null là xóa giá trị.
export class WeighEntryChangeDto {
  /**
   * Id hồ sơ đăng ký (entry_id của góc trong màn cân)
   * @example 42
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  registration_id!: number;

  /**
   * Giờ cân HH:MM; null là xóa
   * @example "07:35"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Matches(WEIGH_TIME_PATTERN)
  weigh_time?: string | null;

  /**
   * Số cân thực (kg, tối đa 2 số thập phân, lớn hơn 0); null là xóa
   * @example 59.8
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(WEIGH_KG_MAX)
  weight_kg?: number | null;

  /**
   * Kết quả cân: PASS (đạt) hoặc FAIL (rớt cân); null là xóa phán quyết
   * @example "PASS"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(WEIGH_STATUSES)
  status?: WeighStatus | null;
}

// Body của PATCH .../weigh-in/days/:day/entries: các dòng cân vừa sửa (autosave của màn cân gửi gộp).
export class SaveWeighEntriesDto {
  /** Các dòng cân cần ghi, 1–500 dòng, mỗi hồ sơ một dòng */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(WEIGH_ENTRIES_MAX)
  @ValidateNested({ each: true })
  @Type(() => WeighEntryChangeDto)
  entries!: WeighEntryChangeDto[];
}
