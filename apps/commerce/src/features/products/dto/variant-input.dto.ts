import { Transform } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min, ValidateIf } from 'class-validator';
import {
  PRICE_MAX_VND,
  PG_INT_MAX,
  VARIANT_NAME_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Một biến thể gửi kèm khi tạo sản phẩm hoặc thêm vào sản phẩm có sẵn; price không gửi thì lấy giá mặc định của sản phẩm.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class VariantInputDto {
  /**
   * Tên biến thể, 1–100 ký tự, không trùng trong cùng sản phẩm (không phân biệt hoa thường)
   * @example "M"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, VARIANT_NAME_MAX_LENGTH)
  name!: string;

  /**
   * Giá bán (VND); không gửi thì bằng default_price của sản phẩm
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
   * Tồn kho ban đầu
   * @example 20
   */
  @IsInt()
  @Min(0)
  @Max(PG_INT_MAX)
  stock!: number;
}
