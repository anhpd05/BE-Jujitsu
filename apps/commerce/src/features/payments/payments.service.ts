import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { API_GLOBAL_PREFIX } from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import { lockOrderByCode, OrdersService } from '../orders/orders.service';
import { Payment, type PaymentResult } from './entities/payment.entity';
import { type ICheckoutForm, SepayGateway } from './sepay-gateway';
import {
  type ISepayPaidNotice,
  isValidIpnSecret,
  readPaidNotice,
} from './sepay-ipn';

// Trang SePay đưa fan về sau khi trả: thành công, lỗi, fan bấm hủy.
export const CHECKOUT_RETURN_RESULTS = ['success', 'error', 'cancel'] as const;
export type CheckoutReturnResult = (typeof CHECKOUT_RETURN_RESULTS)[number];

// Kết quả xử lý một IPN, để log và test.
export type IpnOutcome =
  'IGNORED' | 'DUPLICATE' | 'ORDER_NOT_FOUND' | PaymentResult;

// Thanh toán qua cổng SePay: dựng form thanh toán đã ký cho đơn của fan, nhận IPN (nguồn sự thật duy nhất về tiền: trang
// success chỉ để hiển thị), ghi khoản tiền và đổi trạng thái đơn trong cùng một transaction.
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly orders: OrdersService,
    private readonly gateway: SepayGateway,
    private readonly config: ConfigService,
  ) {}

  // Dựng form thanh toán SePay cho đơn của fan; đơn không phải chờ thanh toán hoặc đã quá hạn thì 409.
  async createCheckout(userId: string, code: string): Promise<ICheckoutForm> {
    const order = await this.orders.getMyOrder(userId, code);
    if (order.status !== 'PENDING_PAYMENT') {
      throw new ConflictException('ORDER_STATUS_INVALID');
    }
    if (order.expiresAt <= new Date()) {
      throw new ConflictException('ORDER_PAYMENT_EXPIRED');
    }
    return this.gateway.buildCheckoutForm({
      orderCode: order.code,
      amount: order.total,
      description: `Thanh toan don hang ${order.code}`,
      customerId: userId,
      successUrl: this.buildReturnUrl('success', order.code),
      errorUrl: this.buildReturnUrl('error', order.code),
      cancelUrl: this.buildReturnUrl('cancel', order.code),
    });
  }

  // Xử lý một IPN của SePay. Sai X-Secret-Key → 401. Chỉ ghi nhận ORDER_PAID đã duyệt; mỗi transaction.id ghi một lần
  // (gửi lại thì bỏ qua). Lỗi hạ tầng thì ném để SePay gửi lại.
  async handleIpn(
    secretHeader: string | undefined,
    body: unknown,
  ): Promise<IpnOutcome> {
    const expected = this.config.getOrThrow<string>('SEPAY_IPN_SECRET');
    if (!isValidIpnSecret(secretHeader, expected)) {
      throw new UnauthorizedException('INVALID_IPN_SECRET');
    }
    const notice = readPaidNotice(body);
    if (!notice) return 'IGNORED';
    const outcome = await this.applyPaidNotice(notice, body);
    this.logger.log(
      `IPN ${notice.orderCode} giao dịch ${notice.transactionId}: ${outcome}`,
    );
    return outcome;
  }

  // Ghi khoản tiền và đổi đơn trong một transaction (đơn bị khóa): đủ tiền + đang chờ → PAID; đơn đã hủy → chờ hoàn
  // tiền; lệch số tiền → ghi lại, đơn giữ nguyên. Đơn ở trạng thái khác (đã PAID trước đó) cũng ghi là phải hoàn.
  private async applyPaidNotice(
    notice: ISepayPaidNotice,
    rawPayload: unknown,
  ): Promise<IpnOutcome> {
    try {
      return await this.payments.manager.transaction(async (manager) => {
        // Mã đơn lạ (đơn của môi trường khác, gõ tay trên SePay) là lỗi vĩnh viễn: trả 200 để SePay thôi gửi lại.
        const order = await lockOrderByCode(manager, notice.orderCode).catch(
          (err: unknown) => {
            if (err instanceof NotFoundException) return null;
            throw err;
          },
        );
        if (!order) return 'ORDER_NOT_FOUND';

        let result: PaymentResult;
        if (notice.amount !== order.total) result = 'AMOUNT_MISMATCH';
        else if (order.status === 'PENDING_PAYMENT') result = 'APPLIED';
        else result = 'LATE_REFUND_REQUIRED';

        await manager.save(
          manager.create(Payment, {
            orderId: order.id,
            provider: 'SEPAY',
            providerTransactionId: notice.transactionId,
            paymentMethod: notice.paymentMethod,
            amount: notice.amount,
            result,
            rawPayload: { ipn: rawPayload },
          }),
        );
        if (result === 'APPLIED') await this.orders.markPaid(manager, order);
        if (result === 'LATE_REFUND_REQUIRED' && order.status === 'CANCELLED') {
          await this.orders.markLatePaymentForRefund(manager, order);
        }
        return result;
      });
    } catch (err) {
      // Trùng transaction.id: IPN gửi lại một giao dịch đã ghi → không làm gì, vẫn trả 200 cho SePay.
      if (isUniqueViolation(err)) return 'DUPLICATE';
      throw err;
    }
  }

  // Địa chỉ trang SePay đưa fan về: {PUBLIC_API_URL}/api/commerce/payments/sepay/return/{kết quả}?order=<mã đơn>.
  private buildReturnUrl(result: CheckoutReturnResult, orderCode: string) {
    const base = this.config
      .getOrThrow<string>('PUBLIC_API_URL')
      .replace(/\/+$/, '');
    return `${base}/${API_GLOBAL_PREFIX}/payments/sepay/return/${result}?order=${encodeURIComponent(orderCode)}`;
  }
}
