import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ORDER_EXPIRY_LOOKUP_GRACE_MINUTES } from '../../common/constants';
import type { ShopOrder } from '../orders/entities/shop-order.entity';
import { OrdersService } from '../orders/orders.service';
import { SepayGateway } from './sepay-gateway';

// Mỗi phút: hủy đơn chờ thanh toán đã quá hạn và trả hàng về kho. Trước khi hủy hỏi SePay để không hủy nhầm đơn fan đã
// trả mà IPN chưa tới: SePay báo đã thu tiền thì gia hạn chờ IPN; hỏi không được thì để lượt sau, trừ khi đã quá hạn
// lâu (ORDER_EXPIRY_LOOKUP_GRACE_MINUTES) thì vẫn hủy để không giữ hàng mãi.
@Injectable()
export class ExpirePendingOrdersJob {
  private readonly logger = new Logger(ExpirePendingOrdersJob.name);
  // Một lượt chưa xong thì lượt kế bỏ qua, không chạy chồng.
  private running = false;

  constructor(
    private readonly orders: OrdersService,
    private readonly gateway: SepayGateway,
  ) {}

  // Chạy một lượt; lỗi được log, không làm dừng app.
  @Cron(CronExpression.EVERY_MINUTE)
  async expirePendingOrders(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      const expired = await this.orders.findExpiredPendingOrders(now);
      for (const order of expired) await this.expireOrder(order, now);
    } catch (err) {
      this.logger.error(
        `Lượt hủy đơn hết hạn lỗi: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }

  // Xử lý một đơn quá hạn theo kết quả hỏi SePay.
  private async expireOrder(
    { code, expiresAt }: Pick<ShopOrder, 'code' | 'expiresAt'>,
    now: Date,
  ): Promise<void> {
    const lookup = await this.gateway.lookupOrder(code);
    const graceEndsAt =
      expiresAt.getTime() + ORDER_EXPIRY_LOOKUP_GRACE_MINUTES * 60_000;
    if (lookup === 'UNKNOWN' && now.getTime() < graceEndsAt) return;
    if (lookup === 'CAPTURED') {
      await this.orders.extendPaymentWindow(code, now);
      this.logger.warn(
        `Đơn ${code}: SePay đã thu tiền nhưng chưa có IPN, gia hạn chờ`,
      );
      return;
    }
    if (await this.orders.cancelExpiredOrder(code, now)) {
      this.logger.log(
        `Đơn ${code} hết hạn thanh toán, đã hủy và trả hàng về kho`,
      );
    }
  }
}
