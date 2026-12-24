import { PageQueryDto } from '../../../common/page-query.dto';

// Query của GET /me/ticket-orders: chỉ phân trang, đơn mới nhất trước.
export class ListMyTicketOrdersQueryDto extends PageQueryDto {}
