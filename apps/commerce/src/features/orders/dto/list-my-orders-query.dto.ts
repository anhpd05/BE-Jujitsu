import { PageQueryDto } from '../../../common/page-query.dto';

// Query của GET /me/orders: chỉ phân trang, đơn mới nhất trước.
export class ListMyOrdersQueryDto extends PageQueryDto {}
