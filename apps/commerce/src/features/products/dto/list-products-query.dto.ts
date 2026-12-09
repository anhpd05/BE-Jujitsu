import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { PageQueryDto } from '../../../common/page-query.dto';
import { parseBooleanQuery } from '../../../common/validators';
import { PRODUCT_TAGS, type ProductTag } from '../entities/product.entity';

// Query của GET /admin/products và /public/products: phân trang, tìm theo tên, lọc nhãn; admin lọc thêm đang bán.
export class ListProductsQueryDto extends PageQueryDto {
  /** Tìm trong tên sản phẩm, không phân biệt hoa thường */
  @IsOptional()
  @IsString()
  @Length(1, 255)
  search?: string;

  /** Chỉ lấy sản phẩm có nhãn này */
  @IsOptional()
  @IsIn(PRODUCT_TAGS)
  tag?: ProductTag;

  /** (admin) true chỉ lấy sản phẩm đang bán, false chỉ lấy sản phẩm ngừng bán */
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  is_active?: boolean;
}
