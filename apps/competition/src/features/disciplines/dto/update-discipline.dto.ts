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
  CODE_MAX_LENGTH,
  DISCIPLINE_SHORT_CODE_MAX_LENGTH,
  MAX_ROUND_COUNT,
  MAX_ROUND_SECONDS,
  MIN_ROUND_COUNT,
  MIN_ROUND_SECONDS,
  SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import {
  trimStringField,
  upperCaseStringField,
} from '../../../common/validators';

// Thứ tự hiển thị lớn nhất chấp nhận; số lớn hơn là nhập nhầm.
const MAX_DISPLAY_ORDER = 9999;

// Trường BTC được sửa trên loại hình; không gửi trường nào thì service trả 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateDisciplineDto {
  /**
   * Mã loại hình mới, 1–50 ký tự, lưu chữ hoa
   * @example "NE_WAZA"
   */
  @Transform(upperCaseStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, CODE_MAX_LENGTH)
  code?: string;

  /**
   * Tên tiếng Việt mới, 1–100 ký tự
   * @example "Ne-Waza"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, SHORT_TEXT_MAX_LENGTH)
  name?: string;

  /**
   * Mã ngắn mới, tối đa 10 ký tự
   * @example "NW"
   */
  @Transform(upperCaseStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(DISCIPLINE_SHORT_CODE_MAX_LENGTH)
  short_code?: string;

  /**
   * Mô tả mới
   * @example "Thi đấu thế ngã, khóa siết trên thảm"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  description?: string;

  /**
   * Thứ tự hiển thị mới, 0–9999
   * @example 1
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_DISPLAY_ORDER)
  display_order?: number;

  /**
   * Số hiệp mỗi trận mới, 1–5
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(MIN_ROUND_COUNT)
  @Max(MAX_ROUND_COUNT)
  round_count?: number;

  /**
   * Số giây mỗi hiệp mới, 30–900
   * @example 180
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(MIN_ROUND_SECONDS)
  @Max(MAX_ROUND_SECONDS)
  round_seconds?: number;

  /** Bật hoặc tắt loại hình (tắt thì không chọn được khi tạo hạng mục mới) */
  // Không đặt @example: mẫu false làm Execute trên Swagger tắt luôn loại hình.
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;
}
