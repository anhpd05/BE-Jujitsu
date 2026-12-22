// @nestjs/schedule bản 12 chỉ có ESM, Jest (CommonJS) không nạp được; test gọi thẳng hàm của job nên thay @Cron rỗng.
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: { EVERY_MINUTE: '* * * * *' },
}));

import type { OrdersService } from '../orders/orders.service';
import type { TicketOrdersService } from '../tickets/ticket-orders.service';
import { ExpirePendingOrdersJob } from './expire-pending-orders.job';
import type { PaymentsService } from './payments.service';
import type { SepayGateway, SepayOrderLookup } from './sepay-gateway';
import type { ISepayPaidNotice } from './sepay-ipn';

const ORDER_CODE = 'DH261208ABCDEFGH';
const EXPIRED_AT = new Date('2026-12-08T10:00:00Z');

const PAID: ISepayPaidNotice = {
  orderCode: ORDER_CODE,
  transactionId: '741c0df9-f328-11f1-8895-0afffe87053b',
  paymentMethod: 'BANK_TRANSFER',
  amount: 32000,
};

// Dựng job với một đơn quá hạn, SePay trả `lookup`; `stillPending` = sau khi ghi tiền đơn vẫn chưa PAID (lệch tiền).
function createJob(lookup: SepayOrderLookup, stillPending = false) {
  const orders = {
    findExpiredPendingOrders: jest.fn(async () => [
      { code: ORDER_CODE, expiresAt: EXPIRED_AT },
    ]),
    cancelExpiredOrder: jest.fn(async () => true),
    refundUnmatchedPayment: jest.fn(async () => stillPending),
  };
  const ticketOrders = {
    findExpiredPendingOrders: jest.fn(async () => [] as unknown[]),
    cancelExpiredOrder: jest.fn(async () => true),
  };
  const gateway = { lookupOrder: jest.fn(async () => lookup) };
  const payments = { recordPayment: jest.fn(async () => 'APPLIED') };
  const job = new ExpirePendingOrdersJob(
    orders as unknown as OrdersService,
    gateway as unknown as SepayGateway,
    payments as unknown as PaymentsService,
    ticketOrders as unknown as TicketOrdersService,
  );
  return { job, orders, payments, ticketOrders };
}

// Chạy một lượt job ở thời điểm `now`.
async function runAt(job: ExpirePendingOrdersJob, now: Date) {
  jest.useFakeTimers({ now });
  try {
    await job.expirePendingOrders();
  } finally {
    jest.useRealTimers();
  }
}

describe('ExpirePendingOrdersJob', () => {
  const justAfterExpiry = new Date('2026-12-08T10:01:00Z');

  it('SePay đã thu mà IPN chưa tới → ghi nhận khoản tiền theo mã giao dịch, không hủy đơn', async () => {
    const raw = { data: { order_status: 'CAPTURED' } };
    const { job, orders, payments } = createJob({
      status: 'CAPTURED',
      payments: [PAID],
      raw,
    });
    await runAt(job, justAfterExpiry);
    expect(payments.recordPayment).toHaveBeenCalledWith(PAID, { lookup: raw });
    expect(orders.cancelExpiredOrder).not.toHaveBeenCalled();
  });

  it('SePay đã thu nhưng đơn vẫn chưa PAID (lệch tiền) → chuyển hoàn tiền, không hủy thường', async () => {
    const { job, orders } = createJob(
      { status: 'CAPTURED', payments: [PAID], raw: {} },
      true,
    );
    await runAt(job, justAfterExpiry);
    expect(orders.refundUnmatchedPayment).toHaveBeenCalledWith(
      ORDER_CODE,
      justAfterExpiry,
    );
    expect(orders.cancelExpiredOrder).not.toHaveBeenCalled();
  });

  it('SePay chưa thu → hủy đơn, không ghi tiền', async () => {
    const { job, orders, payments } = createJob({ status: 'NOT_CAPTURED' });
    await runAt(job, justAfterExpiry);
    expect(orders.cancelExpiredOrder).toHaveBeenCalledWith(
      ORDER_CODE,
      justAfterExpiry,
    );
    expect(payments.recordPayment).not.toHaveBeenCalled();
  });

  it('đơn vé quá hạn chưa thu → nhả chỗ qua service đơn vé, không đụng đơn hàng', async () => {
    const { job, orders, ticketOrders } = createJob({ status: 'NOT_CAPTURED' });
    orders.findExpiredPendingOrders.mockResolvedValue([]);
    ticketOrders.findExpiredPendingOrders.mockResolvedValue([
      { code: 'VE261208ABCDEFGH', expiresAt: EXPIRED_AT },
    ]);
    await runAt(job, justAfterExpiry);
    expect(ticketOrders.cancelExpiredOrder).toHaveBeenCalledWith(
      'VE261208ABCDEFGH',
      justAfterExpiry,
    );
    expect(orders.cancelExpiredOrder).not.toHaveBeenCalled();
  });

  it('không hỏi được SePay → đợi lượt sau; quá 30 phút sau hạn thì vẫn hủy', async () => {
    const waiting = createJob({ status: 'UNKNOWN' });
    await runAt(waiting.job, justAfterExpiry);
    expect(waiting.orders.cancelExpiredOrder).not.toHaveBeenCalled();

    const late = createJob({ status: 'UNKNOWN' });
    await runAt(late.job, new Date('2026-12-08T10:31:00Z'));
    expect(late.orders.cancelExpiredOrder).toHaveBeenCalledTimes(1);
  });
});
