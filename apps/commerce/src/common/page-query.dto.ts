import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { LIST_MAX_PAGE, LIST_MAX_PAGE_SIZE } from './constants';

// Query phân trang dùng chung cho các danh sách lớn (đơn hàng, sản phẩm); DTO query của từng danh sách kế thừa.
export abstract class PageQueryDto {
  /** Trang, từ 1 (mặc định 1, tối đa 10000) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIST_MAX_PAGE)
  page?: number;

  /** Số dòng mỗi trang, 1–100 (mặc định 20) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIST_MAX_PAGE_SIZE)
  limit?: number;
}
