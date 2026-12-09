import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { PageQueryDto } from '../../../common/page-query.dto';
import {
  ORDER_STATUSES,
  type OrderStatus,
} from '../entities/shop-order.entity';

// Query của GET /admin/orders: phân trang, lọc trạng thái, tìm theo mã đơn, tên hoặc SĐT người nhận.
export class ListOrdersQueryDto extends PageQueryDto {
  /** Chỉ lấy đơn ở trạng thái này */
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;

  /** Tìm trong mã đơn, tên hoặc số điện thoại người nhận, không phân biệt hoa thường */
  @IsOptional()
  @IsString()
  @Length(1, 255)
  search?: string;
}
