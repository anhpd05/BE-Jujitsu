import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ORDER_EXPIRY_LOOKUP_GRACE_MINUTES } from '../../common/constants';
import type { ShopOrder } from '../orders/entities/shop-order.entity';
import { OrdersService } from '../orders/orders.service';
import { TicketOrdersService } from '../tickets/ticket-orders.service';
import { PaymentsService } from './payments.service';
import { SepayGateway } from './sepay-gateway';

// Mỗi phút: hủy đơn hàng, đơn vé chờ thanh toán đã quá hạn và trả hàng về kho, nhả ghế. Trước khi hủy hỏi SePay để không hủy nhầm đơn fan đã
// trả mà IPN chưa tới (hoặc SePay gửi IPN hỏng hết lượt): SePay báo đã thu thì tự ghi nhận khoản tiền theo đúng mã giao
// dịch (IPN tới sau bị chặn trùng); đã thu mà đơn vẫn chưa PAID (lệch số tiền) thì hủy và chuyển chờ hoàn tiền. Hỏi
// không được thì để lượt sau, trừ khi đã quá hạn lâu (ORDER_EXPIRY_LOOKUP_GRACE_MINUTES) thì vẫn hủy để không giữ hàng mãi.
@Injectable()
export class ExpirePendingOrdersJob {
  private readonly logger = new Logger(ExpirePendingOrdersJob.name);
  // Một lượt chưa xong thì lượt kế bỏ qua, không chạy chồng.
  private running = false;

  constructor(
    private readonly orders: OrdersService,
    private readonly gateway: SepayGateway,
    private readonly payments: PaymentsService,
    private readonly ticketOrders: TicketOrdersService,
  ) {}

  // Chạy một lượt; lỗi được log, không làm dừng app.
  @Cron(CronExpression.EVERY_MINUTE)
  async expirePendingOrders(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      for (const service of [this.orders, this.ticketOrders]) {
        const expired = await service.findExpiredPendingOrders(now);
        for (const order of expired)
          await this.expireOrder(service, order, now);
      }
    } catch (err) {
      this.logger.error(
        `Lượt hủy đơn hết hạn lỗi: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }

  // Xử lý một đơn hàng hoặc đơn vé quá hạn theo kết quả hỏi SePay.
  private async expireOrder(
    service: OrdersService | TicketOrdersService,
    { code, expiresAt }: Pick<ShopOrder, 'code' | 'expiresAt'>,
    now: Date,
  ): Promise<void> {
    const lookup = await this.gateway.lookupOrder(code);
    const graceEndsAt =
      expiresAt.getTime() + ORDER_EXPIRY_LOOKUP_GRACE_MINUTES * 60_000;
    if (lookup.status === 'UNKNOWN' && now.getTime() < graceEndsAt) return;
    if (lookup.status === 'CAPTURED') {
      for (const notice of lookup.payments) {
        const result = await this.payments.recordPayment(notice, {
          lookup: lookup.raw,
        });
        this.logger.warn(
          `Đơn ${code}: chưa có IPN, ghi nhận từ tra SePay giao dịch ${notice.transactionId}: ${result}`,
        );
      }
      if (await service.refundUnmatchedPayment(code, now)) {
        this.logger.error(
          `Đơn ${code}: SePay đã thu nhưng số tiền không khớp đơn, đã hủy và chuyển chờ hoàn tiền`,
        );
      }
      return;
    }
    if (await service.cancelExpiredOrder(code, now)) {
      this.logger.log(
        `Đơn ${code} hết hạn thanh toán, đã hủy và trả hàng về kho`,
      );
    }
  }
}
