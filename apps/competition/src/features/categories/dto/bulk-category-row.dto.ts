import { Transform } from 'class-transformer';
import {
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  CODE_MAX_LENGTH,
  NAME_MAX_LENGTH,
  WEIGHT_CLASS_MAX_LENGTH,
  WEIGHT_CLASS_PATTERN,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Một dòng trong lô tạo hạng mục: mỗi dòng ra một hạng mục (cùng loại hình, giới, tuổi của lô, khác hạng cân).
export class BulkCategoryRowDto {
  /**
   * Hạng cân dạng chữ: số có thể có dấu + ở đầu ("60", "+94", "62.5"); không gửi hoặc null là không chia cân
   * @example "60"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(WEIGHT_CLASS_MAX_LENGTH)
  @Matches(WEIGHT_CLASS_PATTERN, {
    message: 'weight_class phải là số, có thể có dấu + ở đầu, vd 60 hoặc +94',
  })
  weight_class?: string | null;

  /**
   * Tên hạng mục, 1–255 ký tự, không trùng hạng mục khác của giải (không phân biệt hoa thường)
   * @example "Ne-Waza Nam 60kg O18"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Mã ngắn hạng mục, tối đa 50 ký tự; không gửi thì để trống
   * @example "NWM60"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(CODE_MAX_LENGTH)
  code?: string;
}
