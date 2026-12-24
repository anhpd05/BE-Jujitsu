import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiResponse } from '@nestjs/swagger';
import {
  AdminRoute,
  CurrentUser,
  Public,
  UserRoute,
} from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import {
  LIST_DEFAULT_PAGE_SIZE,
  TICKET_MAX_GENERAL_PER_ORDER,
  TICKET_MAX_SEATED_PER_ORDER,
  TICKET_SEATS_PER_ROW,
  TICKET_SERVICE_FEE_VND,
} from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { requireIdempotencyKey } from '../../common/utils';
import { OrderNoteDto } from '../orders/dto/order-note.dto';
import { CheckInTicketDto } from './dto/check-in-ticket.dto';
import { CreateTicketOrderDto } from './dto/create-ticket-order.dto';
import { CreateTicketSessionDto } from './dto/create-ticket-session.dto';
import { ListMyTicketOrdersQueryDto } from './dto/list-my-ticket-orders-query.dto';
import { ListTicketOrdersQueryDto } from './dto/list-ticket-orders-query.dto';
import { UpdateTicketSessionDto } from './dto/update-ticket-session.dto';
import type { TicketOrder } from './entities/ticket-order.entity';
import type { TicketSession } from './entities/ticket-session.entity';
import type { TicketZone } from './entities/ticket-zone.entity';
import { seatRowLabels } from './ticket-codes';
import { TicketOrdersService } from './ticket-orders.service';
import { TicketSessionsService } from './ticket-sessions.service';

// App của fan: các buổi đang bán vé, không cần đăng nhập.
@Controller('public/ticket-sessions')
export class PublicTicketSessionsController {
  constructor(private readonly sessions: TicketSessionsService) {}

  // Trả mọi buổi đang bán, chưa bắt đầu, kèm giá, số chỗ còn và ghế đã có người giữ; phí dịch vụ tính trên mỗi vé.
  @Public()
  @Get()
  async listSessions() {
    const sessions = await this.sessions.listOnSale(new Date());
    const takenByZone = await this.sessions.findTakenSeats(
      sessions.flatMap((session) => session.zones.map((zone) => zone.id)),
    );
    return {
      service_fee: TICKET_SERVICE_FEE_VND,
      items: sessions.map((session) => ({
        ...toSessionResponse(session),
        zones: session.zones.map((zone) => ({
          ...toZoneResponse(zone),
          taken_seats: takenByZone.get(zone.id) ?? [],
        })),
      })),
    };
  }
}

// Đơn vé của fan đang đăng nhập. Mở thanh toán: POST /me/ticket-orders/:code/checkout ở feature payments.
@Controller('me/ticket-orders')
export class MyTicketOrdersController {
  constructor(private readonly orders: TicketOrdersService) {}

  // Giữ chỗ 15 phút (201), trả đơn PENDING_PAYMENT; cùng Idempotency-Key thì trả lại đơn cũ.
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: '8–64 ký tự [A-Za-z0-9_-]; gửi lại cùng key thì trả đơn cũ',
  })
  @ApiResponse({
    status: 400,
    description: 'IDEMPOTENCY_KEY_REQUIRED hoặc TICKET_SELECTION_INVALID',
  })
  @ApiResponse({
    status: 409,
    description:
      'SEAT_TAKEN, TICKET_SOLD_OUT, TICKET_NOT_ON_SALE, hoặc TICKET_ORDER_PENDING (đang có đơn vé chờ thanh toán)',
  })
  @UserRoute()
  @Post()
  async createOrder(
    @CurrentUser() user: IAuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreateTicketOrderDto,
  ) {
    return toOrderResponse(
      await this.orders.createOrder(
        user.id,
        {
          zoneId: dto.zone_id,
          seats: dto.seats,
          quantity: dto.quantity,
          idempotencyKey: requireIdempotencyKey(idempotencyKey),
        },
        new Date(),
      ),
    );
  }

  // Trả một trang đơn vé của fan, mới nhất trước; mã vé chỉ có khi đơn PAID.
  @UserRoute()
  @Get()
  async listMyOrders(
    @CurrentUser() user: IAuthUser,
    @Query() query: ListMyTicketOrdersQueryDto,
  ) {
    const result = await this.orders.listMyOrders(
      user.id,
      query.page ?? 1,
      query.limit ?? LIST_DEFAULT_PAGE_SIZE,
    );
    return { ...result, items: result.items.map(toOrderResponse) };
  }

  // Trả một đơn vé của fan; đơn của người khác hoặc không có thì 404.
  @UserRoute()
  @Get(':code')
  async getMyOrder(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toOrderResponse(await this.orders.getMyOrder(user.id, code));
  }

  // Fan hủy đơn chưa thanh toán, nhả chỗ ngay; đã thanh toán thì 409.
  @UserRoute()
  @Post(':code/cancel')
  @HttpCode(200)
  async cancelMyOrder(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toOrderResponse(await this.orders.cancelMyOrder(user.id, code));
  }
}

// CMS mở bán và ngừng bán buổi thi đấu.
@Controller('admin/ticket-sessions')
export class AdminTicketSessionsController {
  constructor(private readonly sessions: TicketSessionsService) {}

  // Trả mọi buổi, kể cả đã qua và đã ngừng bán.
  @AdminRoute('TICKET_SESSIONS_LIST')
  @Get()
  async listSessions() {
    const sessions = await this.sessions.listAll();
    return { items: sessions.map(toAdminSessionResponse) };
  }

  // Mở bán một buổi kèm các khu (201).
  @AdminRoute('TICKET_SESSIONS_CREATE')
  @Post()
  async createSession(@Body() dto: CreateTicketSessionDto) {
    return toAdminSessionResponse(
      await this.sessions.createSession(
        {
          eventName: dto.event_name,
          name: dto.name,
          shortName: dto.short_name,
          venue: dto.venue,
          gate: dto.gate,
          doorsOpenAt: new Date(dto.doors_open_at),
          startsAt: new Date(dto.starts_at),
          zones: dto.zones.map((zone) => ({
            code: zone.code,
            name: zone.name,
            note: zone.note ?? '',
            price: zone.price,
            seatRows: zone.seat_rows,
            capacity: zone.capacity,
          })),
        },
        new Date(),
      ),
    );
  }

  // Bật, tắt bán vé; vé đã bán vẫn dùng được.
  @AdminRoute('TICKET_SESSIONS_UPDATE')
  @Patch(':id')
  async updateSession(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateTicketSessionDto,
  ) {
    return toAdminSessionResponse(
      await this.sessions.setOnSale(id, dto.is_on_sale),
    );
  }
}

// CMS xử lý đơn vé.
@Controller('admin/ticket-orders')
export class AdminTicketOrdersController {
  constructor(private readonly orders: TicketOrdersService) {}

  // Trả một trang đơn vé; lọc trạng thái, tìm theo mã đơn. Không trả mã vé.
  @AdminRoute('TICKET_ORDERS_LIST')
  @Get()
  async listOrders(@Query() query: ListTicketOrdersQueryDto) {
    const result = await this.orders.listOrders({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      status: query.status,
      search: query.search,
    });
    return { ...result, items: result.items.map(toAdminOrderResponse) };
  }

  // Hủy đơn và nhả chỗ, note (lý do) bắt buộc: chưa trả → CANCELLED, đã trả → REFUND_PENDING.
  @AdminRoute('TICKET_ORDERS_CANCEL')
  @Post(':code/cancel')
  @HttpCode(200)
  async cancelOrder(@Param('code') code: string, @Body() dto: OrderNoteDto) {
    if (!dto.note) throw new BadRequestException('CANCEL_REASON_REQUIRED');
    return toAdminOrderResponse(
      await this.orders.cancelOrderByAdmin(code, dto.note),
    );
  }

  // Xác nhận đã hoàn tiền, note (mã giao dịch chuyển khoản) bắt buộc.
  @AdminRoute('TICKET_ORDERS_REFUND')
  @Post(':code/refund')
  @HttpCode(200)
  async confirmRefund(@Param('code') code: string, @Body() dto: OrderNoteDto) {
    if (!dto.note) throw new BadRequestException('REFUND_NOTE_REQUIRED');
    return toAdminOrderResponse(
      await this.orders.confirmRefund(code, dto.note),
    );
  }
}

// Nhân viên soát vé ở cổng.
@Controller('admin/tickets')
export class AdminTicketsController {
  constructor(private readonly orders: TicketOrdersService) {}

  // Quét QR: hợp lệ thì đánh dấu đã dùng và trả khu, ghế; mỗi mã chỉ vào được một lần.
  @AdminRoute('TICKETS_CHECK_IN')
  @Post('check-in')
  @HttpCode(200)
  async checkIn(@Body() dto: CheckInTicketDto) {
    const ticket = await this.orders.checkIn(dto.session_id, dto.code);
    return {
      code: ticket.code,
      session_name: ticket.zone.session.name,
      zone_name: ticket.zone.name,
      seat: ticket.seat,
      used_at: ticket.usedAt,
    };
  }
}

// Đổi buổi sang response chung (chưa có khu).
function toSessionResponse(session: TicketSession) {
  return {
    id: session.id,
    event_name: session.eventName,
    name: session.name,
    short_name: session.shortName,
    venue: session.venue,
    gate: session.gate,
    doors_open_at: session.doorsOpenAt,
    starts_at: session.startsAt,
  };
}

// Đổi khu sang response; rows rỗng là khu ghế tự do.
function toZoneResponse(zone: TicketZone) {
  return {
    id: zone.id,
    code: zone.code,
    name: zone.name,
    note: zone.note,
    price: zone.price,
    rows: seatRowLabels(zone.seatRows),
    seats_per_row: zone.seatRows > 0 ? TICKET_SEATS_PER_ROW : 0,
    max_per_order:
      zone.seatRows > 0
        ? TICKET_MAX_SEATED_PER_ORDER
        : TICKET_MAX_GENERAL_PER_ORDER,
    capacity: zone.capacity,
    available: zone.available,
  };
}

// Buổi cho CMS: thêm trạng thái bán.
function toAdminSessionResponse(session: TicketSession) {
  return {
    ...toSessionResponse(session),
    is_on_sale: session.isOnSale,
    zones: session.zones.map(toZoneResponse),
  };
}

// Phần chung của đơn vé cho fan và admin.
function toBaseOrderResponse(order: TicketOrder) {
  return {
    code: order.code,
    status: order.status,
    session: toSessionResponse(order.zone.session),
    zone: { id: order.zone.id, code: order.zone.code, name: order.zone.name },
    quantity: order.quantity,
    unit_price: order.unitPrice,
    service_fee: order.serviceFee,
    total: order.total,
    expires_at: order.expiresAt,
    paid_at: order.paidAt,
    cancelled_at: order.cancelledAt,
    cancel_reason: order.cancelReason,
    refunded_at: order.refundedAt,
    created_at: order.createdAt,
  };
}

// Đơn vé cho chủ đơn. Mã vé (nội dung QR) chỉ có khi đã thanh toán, trước đó là null.
function toOrderResponse(order: TicketOrder) {
  return {
    ...toBaseOrderResponse(order),
    tickets: order.tickets.map((ticket) => ({
      seat: ticket.seat,
      code: order.status === 'PAID' ? ticket.code : null,
      used_at: ticket.usedAt,
    })),
  };
}

// Đơn vé cho admin: không có mã vé (lộ mã là vào cửa được), thêm người mua, ai hủy, ghi chú hoàn tiền.
function toAdminOrderResponse(order: TicketOrder) {
  return {
    ...toBaseOrderResponse(order),
    tickets: order.tickets.map((ticket) => ({
      seat: ticket.seat,
      used_at: ticket.usedAt,
    })),
    user_id: order.userId,
    cancelled_by: order.cancelledBy,
    refund_note: order.refundNote,
  };
}
