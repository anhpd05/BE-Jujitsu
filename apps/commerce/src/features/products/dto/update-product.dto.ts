import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  OPTION_LABEL_MAX_LENGTH,
  PRICE_MAX_VND,
  PRODUCT_MAX_IMAGES,
  PRODUCT_MAX_SPECS,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { PRODUCT_TAGS, type ProductTag } from '../entities/product.entity';
import { ProductSpecDto } from './product-spec.dto';

// Dữ liệu sửa sản phẩm: chỉ gửi trường cần đổi (biến thể sửa ở route riêng); không gửi trường nào thì 400 EMPTY_UPDATE.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
export class UpdateProductDto {
  /**
   * Tên sản phẩm, 1–255 ký tự
   * @example "Võ phục Jujitsu trắng"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /** Mô tả dài hiện ở trang chi tiết */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  description?: string;

  /** Bảng thông số kỹ thuật, tối đa 30 dòng */
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(PRODUCT_MAX_SPECS)
  @ValidateNested({ each: true })
  @Type(() => ProductSpecDto)
  specs?: ProductSpecDto[];

  /**
   * Ảnh bìa; null là không có ảnh
   * @example "https://example.vn/vo-phuc.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  image_url?: string | null;

  /** Thư viện ảnh, tối đa 10 đường dẫn */
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(PRODUCT_MAX_IMAGES)
  @IsString({ each: true })
  @MaxLength(IMAGE_URL_MAX_LENGTH, { each: true })
  images?: string[];

  /**
   * Giá mặc định mới (VND); không đổi giá các biến thể đã có
   * @example 450000
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  default_price?: number;

  /** Giá gạch ngang hiển thị (VND); null là không giảm giá */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  display_price?: number | null;

  /**
   * Tên nhóm biến thể hiện trên app (mặc định "Size")
   * @example "Size"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, OPTION_LABEL_MAX_LENGTH)
  option_label?: string;

  /** Nhãn nổi bật: HOT, POPULAR, NEW; null là không gắn */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(PRODUCT_TAGS)
  tag?: ProductTag | null;

  /** Đang bán (mặc định true) */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;
}
