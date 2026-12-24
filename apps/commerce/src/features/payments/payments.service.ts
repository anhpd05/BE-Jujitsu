import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { API_GLOBAL_PREFIX } from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import {
  type OrderStatus,
  ShopOrder,
} from '../orders/entities/shop-order.entity';
import { lockOrderByCode, OrdersService } from '../orders/orders.service';
import { TicketOrder } from '../tickets/entities/ticket-order.entity';
import { isTicketOrderCode } from '../tickets/ticket-codes';
import {
  lockTicketOrderByCode,
  TicketOrdersService,
} from '../tickets/ticket-orders.service';
import { Payment, type PaymentResult } from './entities/payment.entity';
import {
  type IpnLogOutcome,
  type IpnOutcome,
  PaymentIpnLog,
} from './entities/payment-ipn-log.entity';
import { type ICheckoutForm, SepayGateway } from './sepay-gateway';
import {
  type ISepayPaidNotice,
  isValidIpnSecret,
  readIpnRefs,
  readPaidNotice,
} from './sepay-ipn';

// Trang SePay đưa fan về sau khi trả: thành công, lỗi, fan bấm hủy.
export const CHECKOUT_RETURN_RESULTS = ['success', 'error', 'cancel'] as const;
export type CheckoutReturnResult = (typeof CHECKOUT_RETURN_RESULTS)[number];

// Phần của một đơn mà việc thu tiền cần tới; đơn hàng và đơn vé đều có.
interface IPayableOrder {
  id: number;
  code: string;
  status: OrderStatus;
  total: number;
  expiresAt: Date;
}

// Cách ghi tiền cho một loại đơn: khóa đơn theo mã, cột nối ở bảng payments, service đổi trạng thái.
interface IPayableOrderKind<Order extends IPayableOrder> {
  lockOrder: (manager: EntityManager, code: string) => Promise<Order>;
  paymentLink: (
    order: Order,
  ) => Pick<Partial<Payment>, 'orderId' | 'ticketOrderId'>;
  service: {
    markPaid(manager: EntityManager, order: Order): Promise<void>;
    markLatePaymentForRefund(
      manager: EntityManager,
      order: Order,
    ): Promise<void>;
  };
}

// Thanh toán qua cổng SePay: dựng form thanh toán đã ký cho đơn của fan, nhận IPN (nguồn sự thật duy nhất về tiền: trang
// success chỉ để hiển thị), ghi khoản tiền và đổi trạng thái đơn trong cùng một transaction.
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(PaymentIpnLog)
    private readonly ipnLogs: Repository<PaymentIpnLog>,
    private readonly orders: OrdersService,
    private readonly gateway: SepayGateway,
    private readonly config: ConfigService,
    private readonly ticketOrders: TicketOrdersService,
  ) {}

  // Dựng form thanh toán SePay cho đơn hàng của fan; đơn không phải chờ thanh toán hoặc đã quá hạn thì 409.
  async createCheckout(userId: string, code: string): Promise<ICheckoutForm> {
    return this.buildCheckout(
      userId,
      await this.orders.getMyOrder(userId, code),
    );
  }

  // Dựng form thanh toán SePay cho đơn vé của fan; cùng luật với đơn hàng.
  async createTicketCheckout(
    userId: string,
    code: string,
  ): Promise<ICheckoutForm> {
    return this.buildCheckout(
      userId,
      await this.ticketOrders.getMyOrder(userId, code),
    );
  }

  // Xử lý một IPN của SePay. Mọi lần gọi đều ghi một dòng payment_ipn_logs trước khi xử lý (ghi không được thì 500 để
  // SePay gửi lại), xử lý xong cập nhật kết quả. Sai X-Secret-Key → 401. Chỉ ghi nhận ORDER_PAID đã duyệt; mỗi
  // transaction.id ghi một lần (gửi lại thì bỏ qua). Lỗi hạ tầng thì ném để SePay gửi lại.
  async handleIpn(
    secretHeader: string | undefined,
    body: unknown,
    forwardedFor?: string,
  ): Promise<IpnOutcome> {
    const expected = this.config.getOrThrow<string>('SEPAY_IPN_SECRET');
    const secretValid = isValidIpnSecret(secretHeader, expected);
    const log = await this.ipnLogs.save(
      this.ipnLogs.create({
        forwardedFor: forwardedFor?.slice(0, 255) ?? null,
        secretValid,
        ...readIpnRefs(body),
        outcome: 'RECEIVED',
        payload: body ?? null,
      }),
    );
    if (!secretValid) {
      await this.finishIpnLog(log.id, 'INVALID_SECRET');
      throw new UnauthorizedException('INVALID_IPN_SECRET');
    }

    let outcome: IpnOutcome;
    try {
      const notice = readPaidNotice(body);
      outcome = notice
        ? await this.recordPayment(notice, { ipn: body })
        : 'IGNORED';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Ghi ERROR không được (DB vẫn chết) thì chỉ log console: lỗi cần trả cho SePay là lỗi gốc.
      await this.finishIpnLog(log.id, 'ERROR', message).catch(() =>
        this.logger.error(`Không ghi được kết quả log IPN ${log.id}`),
      );
      throw err;
    }
    await this.finishIpnLog(log.id, outcome);
    this.logger.log(`IPN log ${log.id}: ${outcome}`);
    return outcome;
  }

  // Trạng thái hiện tại của đơn hàng hoặc đơn vé theo mã, cho trang trả về (công khai nên chỉ trả trạng thái); không có
  // thì 404.
  async getOrderStatus(code: string): Promise<OrderStatus> {
    const order = await this.payments.manager.findOne<ShopOrder | TicketOrder>(
      isTicketOrderCode(code) ? TicketOrder : ShopOrder,
      { where: { code }, select: { id: true, status: true } },
    );
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    return order.status;
  }

  // Ghi kết quả cuối vào dòng log IPN.
  private async finishIpnLog(
    id: number,
    outcome: IpnLogOutcome,
    error?: string,
  ): Promise<void> {
    await this.ipnLogs.update(id, {
      outcome,
      error: error?.slice(0, 500) ?? null,
    });
  }

  // Ghi khoản tiền và đổi đơn trong một transaction (đơn bị khóa): đủ tiền + đang chờ → PAID; đơn đã hủy → chờ hoàn
  // tiền; lệch số tiền → ghi lại, đơn giữ nguyên. Đơn ở trạng thái khác (đã PAID trước đó) cũng ghi là phải hoàn.
  // Gọi từ IPN và từ job hủy đơn (SePay đã thu mà IPN chưa tới); `source` là body gốc lưu vào raw_payload để đối soát.
  // Cùng transaction.id ghi lần hai (IPN tới sau job, hoặc ngược lại) → DUPLICATE, không làm gì.
  async recordPayment(
    notice: ISepayPaidNotice,
    source: { ipn: unknown } | { lookup: unknown },
  ): Promise<IpnOutcome> {
    return isTicketOrderCode(notice.orderCode)
      ? this.recordOrderPayment(notice, source, {
          lockOrder: lockTicketOrderByCode,
          paymentLink: (order) => ({ ticketOrderId: order.id }),
          service: this.ticketOrders,
        })
      : this.recordOrderPayment(notice, source, {
          lockOrder: lockOrderByCode,
          paymentLink: (order) => ({ orderId: order.id }),
          service: this.orders,
        });
  }

  // Phần chung của recordPayment cho đơn hàng và đơn vé; `kind` cho biết khóa, nối và đổi trạng thái loại đơn đó ra sao.
  private async recordOrderPayment<Order extends IPayableOrder>(
    notice: ISepayPaidNotice,
    source: { ipn: unknown } | { lookup: unknown },
    kind: IPayableOrderKind<Order>,
  ): Promise<IpnOutcome> {
    try {
      return await this.payments.manager.transaction(async (manager) => {
        // Mã đơn lạ (đơn của môi trường khác, gõ tay trên SePay) là lỗi vĩnh viễn: trả 200 để SePay thôi gửi lại.
        const order = await kind
          .lockOrder(manager, notice.orderCode)
          .catch((err: unknown) => {
            if (err instanceof NotFoundException) return null;
            throw err;
          });
        if (!order) return 'ORDER_NOT_FOUND';

        let result: PaymentResult;
        if (notice.amount !== order.total) result = 'AMOUNT_MISMATCH';
        else if (order.status === 'PENDING_PAYMENT') result = 'APPLIED';
        else result = 'LATE_REFUND_REQUIRED';

        await manager.save(
          manager.create(Payment, {
            ...kind.paymentLink(order),
            provider: 'SEPAY',
            providerTransactionId: notice.transactionId,
            paymentMethod: notice.paymentMethod,
            amount: notice.amount,
            result,
            rawPayload: source,
          }),
        );
        if (result === 'APPLIED') await kind.service.markPaid(manager, order);
        if (result === 'LATE_REFUND_REQUIRED' && order.status === 'CANCELLED') {
          await kind.service.markLatePaymentForRefund(manager, order);
        }
        return result;
      });
    } catch (err) {
      // Trùng transaction.id: IPN gửi lại một giao dịch đã ghi → không làm gì, vẫn trả 200 cho SePay.
      if (isUniqueViolation(err)) return 'DUPLICATE';
      throw err;
    }
  }

  // Ký form cho một đơn đang chờ thanh toán và còn hạn.
  private buildCheckout(userId: string, order: IPayableOrder): ICheckoutForm {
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

  // Địa chỉ trang SePay đưa fan về: {PUBLIC_API_URL}/api/commerce/payments/sepay/return/{kết quả}?order=<mã đơn>.
  private buildReturnUrl(result: CheckoutReturnResult, orderCode: string) {
    const base = this.config
      .getOrThrow<string>('PUBLIC_API_URL')
      .replace(/\/+$/, '');
    return `${base}/${API_GLOBAL_PREFIX}/payments/sepay/return/${result}?order=${encodeURIComponent(orderCode)}`;
  }
}
