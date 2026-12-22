import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { PageQueryDto } from '../../../common/page-query.dto';
import {
  TICKET_ORDER_STATUSES,
  type TicketOrderStatus,
} from '../entities/ticket-order.entity';

// Query của GET /admin/ticket-orders: phân trang, lọc trạng thái, tìm theo mã đơn.
export class ListTicketOrdersQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(TICKET_ORDER_STATUSES)
  status?: TicketOrderStatus;

  /** Tìm trong mã đơn vé */
  @IsOptional()
  @IsString()
  @Length(1, 50)
  search?: string;
}
