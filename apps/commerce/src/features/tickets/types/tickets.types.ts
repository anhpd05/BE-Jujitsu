import type { TicketOrderStatus } from '../entities/ticket-order.entity';
import type { TicketZoneCode } from '../entities/ticket-zone.entity';

// Dữ liệu tạo buổi bán vé, đã đổi sang tên trường của entity.
export interface ITicketSessionCreateInput {
  eventName: string;
  name: string;
  shortName: string;
  venue: string;
  gate: string;
  doorsOpenAt: Date;
  startsAt: Date;
  zones: {
    code: TicketZoneCode;
    name: string;
    note: string;
    price: number;
    // Khu có số ghế gửi seatRows; khu tự do gửi capacity. Đúng một trong hai.
    seatRows?: number;
    capacity?: number;
  }[];
}

// Fan chọn chỗ: khu có số ghế gửi seats, khu tự do gửi quantity.
export interface ITicketOrderCreateInput {
  zoneId: number;
  seats?: string[];
  quantity?: number;
  idempotencyKey: string;
}

// Bộ lọc danh sách đơn vé của CMS.
export interface ITicketOrderListFilter {
  page: number;
  limit: number;
  status?: TicketOrderStatus;
  search?: string;
}
