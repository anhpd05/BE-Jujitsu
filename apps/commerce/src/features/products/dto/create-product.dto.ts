import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  PRODUCT_MAX_VARIANTS,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { PRODUCT_TAGS, type ProductTag } from '../entities/product.entity';
import { ProductSpecDto } from './product-spec.dto';
import { VariantInputDto } from './variant-input.dto';

// Dữ liệu admin gửi khi tạo một dòng sản phẩm kèm các biến thể của nó (tạo trong một transaction).
export class CreateProductDto {
  /**
   * Tên sản phẩm, 1–255 ký tự
   * @example "Võ phục Jujitsu trắng"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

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
   * Giá mặc định (VND), dùng cho biến thể không gửi giá
   * @example 450000
   */
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  default_price!: number;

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

  /** Các biến thể tạo cùng, 1–50 dòng; tên trùng nhau thì 400 VARIANT_NAME_DUPLICATE */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PRODUCT_MAX_VARIANTS)
  @ValidateNested({ each: true })
  @Type(() => VariantInputDto)
  variants!: VariantInputDto[];
}
