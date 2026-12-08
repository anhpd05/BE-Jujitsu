import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { QueryFailedError, type Repository } from 'typeorm';
import type { ShopOrder } from '../orders/entities/shop-order.entity';
import type { OrdersService } from '../orders/orders.service';
import type { Payment } from './entities/payment.entity';
import { PaymentsService } from './payments.service';
import type { SepayGateway } from './sepay-gateway';

const IPN_SECRET = 'ipn-secret-for-tests-123';

// Body IPN ORDER_PAID đúng dạng tài liệu SePay, số tiền dạng chuỗi như SePay gửi.
function buildPaidIpn(
  overrides: { amount?: string; transactionId?: string } = {},
) {
  return {
    timestamp: 1759134682,
    notification_type: 'ORDER_PAID',
    order: {
      order_status: 'CAPTURED',
      order_amount: overrides.amount ?? '480000.00',
      order_invoice_number: 'DH261208ABCDEFGH',
    },
    transaction: {
      id: overrides.transactionId ?? '384c66dd-41e6-4316-a544-b4141682595c',
      payment_method: 'BANK_TRANSFER',
      transaction_status: 'APPROVED',
      transaction_amount: overrides.amount ?? '480000',
    },
  };
}

// Dựng PaymentsService với DB, OrdersService giả. `order` là đơn tìm thấy khi khóa theo mã (null = không có);
// `duplicate` = insert payment báo trùng unique (IPN gửi lại).
function createPaymentsServiceWithMocks(options: {
  order: Partial<ShopOrder> | null;
  duplicate?: boolean;
}) {
  const manager = {
    findOne: jest.fn(async () => options.order),
    create: jest.fn((_entity: unknown, data: unknown) => data),
    save: jest.fn(async () => {
      if (options.duplicate) {
        throw new QueryFailedError('INSERT', [], { code: '23505' } as never);
      }
    }),
  };
  const payments = {
    manager: {
      transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
        work(manager),
      ),
    },
  };
  const orders = {
    markPaid: jest.fn(async () => undefined),
    markLatePaymentForRefund: jest.fn(async () => undefined),
  };
  const config = { getOrThrow: jest.fn(() => IPN_SECRET) };
  const service = new PaymentsService(
    payments as unknown as Repository<Payment>,
    orders as unknown as OrdersService,
    {} as SepayGateway,
    config as unknown as ConfigService,
  );
  return { service, orders, manager };
}

const PENDING_ORDER = {
  id: 9,
  code: 'DH261208ABCDEFGH',
  status: 'PENDING_PAYMENT' as const,
  total: 480000,
};

describe('PaymentsService.handleIpn', () => {
  it('sai X-Secret-Key → 401, không chạm DB', async () => {
    const { service, manager } = createPaymentsServiceWithMocks({
      order: PENDING_ORDER,
    });
    await expect(service.handleIpn('wrong', buildPaidIpn())).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(service.handleIpn(undefined, buildPaidIpn())).rejects.toThrow(
      UnauthorizedException,
    );
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('thông báo không phải ORDER_PAID đã duyệt → IGNORED', async () => {
    const { service, orders } = createPaymentsServiceWithMocks({
      order: PENDING_ORDER,
    });
    const voided = { ...buildPaidIpn(), notification_type: 'TRANSACTION_VOID' };
    expect(await service.handleIpn(IPN_SECRET, voided)).toBe('IGNORED');
    const declined = buildPaidIpn();
    declined.transaction.transaction_status = 'DECLINED';
    expect(await service.handleIpn(IPN_SECRET, declined)).toBe('IGNORED');
    expect(orders.markPaid).not.toHaveBeenCalled();
  });

  it('đủ tiền, đơn đang chờ → APPLIED và ghi đơn PAID', async () => {
    const { service, orders, manager } = createPaymentsServiceWithMocks({
      order: PENDING_ORDER,
    });
    expect(await service.handleIpn(IPN_SECRET, buildPaidIpn())).toBe('APPLIED');
    expect(orders.markPaid).toHaveBeenCalledTimes(1);
    expect(manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ amount: 480000, result: 'APPLIED' }),
    );
  });

  it('IPN gửi lại cùng transaction.id → DUPLICATE, không ghi PAID lần hai', async () => {
    const { service, orders } = createPaymentsServiceWithMocks({
      order: PENDING_ORDER,
      duplicate: true,
    });
    expect(await service.handleIpn(IPN_SECRET, buildPaidIpn())).toBe(
      'DUPLICATE',
    );
    expect(orders.markPaid).not.toHaveBeenCalled();
  });

  it('lệch số tiền → AMOUNT_MISMATCH, đơn giữ nguyên', async () => {
    const { service, orders } = createPaymentsServiceWithMocks({
      order: PENDING_ORDER,
    });
    expect(
      await service.handleIpn(IPN_SECRET, buildPaidIpn({ amount: '1000' })),
    ).toBe('AMOUNT_MISMATCH');
    expect(orders.markPaid).not.toHaveBeenCalled();
  });

  it('tiền về khi đơn đã hủy → LATE_REFUND_REQUIRED, chuyển chờ hoàn tiền', async () => {
    const { service, orders } = createPaymentsServiceWithMocks({
      order: { ...PENDING_ORDER, status: 'CANCELLED' },
    });
    expect(await service.handleIpn(IPN_SECRET, buildPaidIpn())).toBe(
      'LATE_REFUND_REQUIRED',
    );
    expect(orders.markLatePaymentForRefund).toHaveBeenCalledTimes(1);
    expect(orders.markPaid).not.toHaveBeenCalled();
  });

  it('mã đơn lạ → ORDER_NOT_FOUND (trả 200 để SePay thôi gửi lại)', async () => {
    const { service } = createPaymentsServiceWithMocks({ order: null });
    expect(await service.handleIpn(IPN_SECRET, buildPaidIpn())).toBe(
      'ORDER_NOT_FOUND',
    );
  });
});
