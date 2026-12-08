import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PRICE_MAX_VND,
  PG_INT_MAX,
  VARIANT_NAME_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Dữ liệu sửa biến thể: chỉ gửi trường cần đổi; stock là tồn kho mới (đặt lại, không cộng dồn).
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateVariantDto {
  /**
   * Tên biến thể, 1–100 ký tự, không trùng trong cùng sản phẩm (không phân biệt hoa thường)
   * @example "M"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, VARIANT_NAME_MAX_LENGTH)
  name?: string;

  /**
   * Giá bán mới (VND)
   * @example 450000
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  price?: number;

  /**
   * Giá gạch ngang hiển thị (VND); null là không giảm giá
   * @example 520000
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  display_price?: number | null;

  /**
   * Tồn kho mới
   * @example 20
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(PG_INT_MAX)
  stock?: number;

  /** Đang bán; false là ngừng bán (fan không thấy, không thêm vào giỏ được) */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;
}
