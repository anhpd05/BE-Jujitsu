import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AdminRoute, CurrentUser, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { LIST_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListMyOrdersQueryDto } from './dto/list-my-orders-query.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { OrderNoteDto } from './dto/order-note.dto';
import type { ShopOrderItem } from './entities/shop-order-item.entity';
import type { ShopOrder } from './entities/shop-order.entity';
import { ApiHeader, ApiResponse } from '@nestjs/swagger';
import { OrdersService } from './orders.service';

// Idempotency-Key: 8–64 ký tự chữ, số, gạch ngang, gạch dưới (app thường gửi UUID).
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// Đơn hàng của fan đang đăng nhập.
@Controller('me/orders')
export class MyOrdersController {
  constructor(private readonly orders: OrdersService) {}

  // Đặt đơn từ giỏ (201), trả đơn PENDING_PAYMENT kèm expires_at; cùng Idempotency-Key thì trả lại đơn cũ.
  // Thiếu header → 400 IDEMPOTENCY_KEY_REQUIRED; giỏ trống → 400 CART_EMPTY; thiếu hàng → 409 OUT_OF_STOCK.
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: '8–64 ký tự [A-Za-z0-9_-]; gửi lại cùng key thì trả đơn cũ',
  })
  @ApiResponse({
    status: 400,
    description:
      'IDEMPOTENCY_KEY_REQUIRED (thiếu/sai header) hoặc CART_EMPTY (giỏ trống)',
  })
  @ApiResponse({
    status: 409,
    description:
      'OUT_OF_STOCK hoặc VARIANT_NOT_FOR_SALE: món hết hàng hoặc ngừng bán',
  })
  @UserRoute()
  @Post()
  async createOrder(
    @CurrentUser() user: IAuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreateOrderDto,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');
    }
    return toOrderResponse(
      await this.orders.createOrder(user.id, {
        variantIds: dto.variant_ids,
        idempotencyKey,
        deliveryInfo: {
          fullName: dto.delivery_info.full_name,
          phone: dto.delivery_info.phone,
          address: dto.delivery_info.address,
          note: dto.delivery_info.note ?? '',
        },
      }),
    );
  }

  // Trả một trang đơn của fan, mới nhất trước.
  @UserRoute()
  @Get()
  async listMyOrders(
    @CurrentUser() user: IAuthUser,
    @Query() query: ListMyOrdersQueryDto,
  ) {
    const result = await this.orders.listMyOrders(
      user.id,
      query.page ?? 1,
      query.limit ?? LIST_DEFAULT_PAGE_SIZE,
    );
    return { ...result, items: result.items.map(toOrderResponse) };
  }

  // Trả một đơn của fan theo mã; đơn của người khác hoặc không có thì 404.
  @UserRoute()
  @Get(':code')
  async getMyOrder(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toOrderResponse(await this.orders.getMyOrder(user.id, code));
  }

  // Fan hủy đơn chưa thanh toán (hàng về kho); đã thanh toán thì 409.
  @UserRoute()
  @Post(':code/cancel')
  @HttpCode(200)
  async cancelMyOrder(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
    @Body() dto: OrderNoteDto,
  ) {
    return toOrderResponse(
      await this.orders.cancelMyOrder(user.id, code, dto.note),
    );
  }

  // Fan xác nhận đã nhận hàng (DELIVERED → COMPLETED).
  @UserRoute()
  @Post(':code/complete')
  @HttpCode(200)
  async completeMyOrder(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toOrderResponse(await this.orders.completeMyOrder(user.id, code));
  }
}

// CMS xử lý đơn hàng. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  // Trả một trang đơn, mới nhất trước; lọc trạng thái, tìm theo mã đơn / tên / SĐT người nhận.
  @AdminRoute('ORDERS_LIST')
  @Get()
  async listOrders(@Query() query: ListOrdersQueryDto) {
    const result = await this.orders.listOrders({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      status: query.status,
      search: query.search,
    });
    return { ...result, items: result.items.map(toAdminOrderResponse) };
  }

  // Trả chi tiết đơn theo mã; không có thì 404.
  @AdminRoute('ORDERS_DETAIL')
  @Get(':code')
  async getOrder(@Param('code') code: string) {
    return toAdminOrderResponse(await this.orders.getOrderByCode(code));
  }

  // Duyệt đơn đã thanh toán (PAID → APPROVED).
  @AdminRoute('ORDERS_APPROVE')
  @Post(':code/approve')
  @HttpCode(200)
  async approveOrder(@Param('code') code: string) {
    return toAdminOrderResponse(
      await this.orders.progressOrder(code, 'approve', undefined),
    );
  }

  // Giao cho đơn vị vận chuyển (APPROVED → SHIPPING); note là mã vận đơn / ghi chú giao hàng.
  @AdminRoute('ORDERS_SHIP')
  @Post(':code/ship')
  @HttpCode(200)
  async shipOrder(@Param('code') code: string, @Body() dto: OrderNoteDto) {
    return toAdminOrderResponse(
      await this.orders.progressOrder(code, 'ship', dto.note),
    );
  }

  // Xác nhận đã giao (SHIPPING → DELIVERED).
  @AdminRoute('ORDERS_DELIVER')
  @Post(':code/deliver')
  @HttpCode(200)
  async deliverOrder(@Param('code') code: string) {
    return toAdminOrderResponse(
      await this.orders.progressOrder(code, 'deliver', undefined),
    );
  }

  // Hoàn tất đơn đã giao khi fan không tự bấm (DELIVERED → COMPLETED).
  @AdminRoute('ORDERS_COMPLETE')
  @Post(':code/complete')
  @HttpCode(200)
  async completeOrder(@Param('code') code: string) {
    return toAdminOrderResponse(
      await this.orders.progressOrder(code, 'complete', undefined),
    );
  }

  // Hủy đơn, note (lý do) bắt buộc: chưa trả → CANCELLED, đã trả → REFUND_PENDING; thiếu lý do thì 400.
  @AdminRoute('ORDERS_CANCEL')
  @Post(':code/cancel')
  @HttpCode(200)
  async cancelOrder(@Param('code') code: string, @Body() dto: OrderNoteDto) {
    if (!dto.note) throw new BadRequestException('CANCEL_REASON_REQUIRED');
    return toAdminOrderResponse(
      await this.orders.cancelOrderByAdmin(code, dto.note),
    );
  }

  // Xác nhận đã hoàn tiền (REFUND_PENDING → REFUNDED), note (mã giao dịch chuyển khoản) bắt buộc.
  @AdminRoute('ORDERS_REFUND')
  @Post(':code/refund')
  @HttpCode(200)
  async confirmRefund(@Param('code') code: string, @Body() dto: OrderNoteDto) {
    if (!dto.note) throw new BadRequestException('REFUND_NOTE_REQUIRED');
    return toAdminOrderResponse(
      await this.orders.confirmRefund(code, dto.note),
    );
  }
}

// Đổi dòng hàng sang response.
function toOrderItemResponse(item: ShopOrderItem) {
  return {
    variant_id: item.variantId,
    product_name: item.productName,
    variant_name: item.variantName,
    unit_price: item.unitPrice,
    quantity: item.quantity,
    line_total: item.unitPrice * item.quantity,
  };
}

// Đổi đơn sang response cho fan (snake_case).
function toOrderResponse(order: ShopOrder) {
  return {
    code: order.code,
    status: order.status,
    items: order.items.map(toOrderItemResponse),
    items_total: order.itemsTotal,
    shipping_fee: order.shippingFee,
    total: order.total,
    delivery_info: {
      full_name: order.deliveryInfo.fullName,
      phone: order.deliveryInfo.phone,
      address: order.deliveryInfo.address,
      note: order.deliveryInfo.note,
    },
    expires_at: order.expiresAt,
    paid_at: order.paidAt,
    shipped_at: order.shippedAt,
    shipping_note: order.shippingNote,
    delivered_at: order.deliveredAt,
    completed_at: order.completedAt,
    cancelled_at: order.cancelledAt,
    cancel_reason: order.cancelReason,
    refunded_at: order.refundedAt,
    created_at: order.createdAt,
  };
}

// Đổi đơn sang response cho admin: thêm người đặt, ai hủy, mốc duyệt, ghi chú hoàn tiền.
function toAdminOrderResponse(order: ShopOrder) {
  return {
    ...toOrderResponse(order),
    user_id: order.userId,
    approved_at: order.approvedAt,
    cancelled_by: order.cancelledBy,
    refund_note: order.refundNote,
    updated_at: order.updatedAt,
  };
}
