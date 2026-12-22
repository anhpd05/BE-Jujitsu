// Test bán vé với Postgres thật (khóa dòng, unique index không giả lập được). Đặt COMMERCE_TEST_DATABASE_URL trỏ tới một
// database tên kết thúc bằng _test; không có biến này (CI) thì bỏ qua. Test tự chạy migration, để lại dữ liệu.
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { createCommerceDataSource } from '../../core/database/data-source';
import type { OrdersService } from '../orders/orders.service';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentIpnLog } from '../payments/entities/payment-ipn-log.entity';
import { PaymentsService } from '../payments/payments.service';
import type { SepayGateway } from '../payments/sepay-gateway';
import { TicketOrder } from './entities/ticket-order.entity';
import { TicketSession } from './entities/ticket-session.entity';
import { TicketZone } from './entities/ticket-zone.entity';
import { Ticket } from './entities/ticket.entity';
import { TicketOrdersService } from './ticket-orders.service';
import { TicketSessionsService } from './ticket-sessions.service';

const databaseUrl = process.env.COMMERCE_TEST_DATABASE_URL ?? '';
const describeWithDatabase = databaseUrl ? describe : describe.skip;
const DATABASE_TIMEOUT_MS = 30_000;
const HOUR_MS = 60 * 60_000;

describeWithDatabase('Bán vé (Postgres thật)', () => {
  let dataSource: DataSource;
  let orders: TicketOrdersService;
  let sessions: TicketSessionsService;
  let payments: PaymentsService;
  let session: TicketSession;
  let vip: TicketZone;
  let general: TicketZone;

  beforeAll(async () => {
    dataSource = await createCommerceDataSource(databaseUrl).initialize();
    // Chốt chặn trước khi chạy DDL: không bao giờ chạy trên DB chung.
    const [{ name }] = await dataSource.query<{ name: string }[]>(
      'SELECT current_database() AS name',
    );
    if (!name.endsWith('_test')) throw new Error(`Không test trên DB ${name}`);
    await dataSource.runMigrations({ transaction: 'all' });
    orders = new TicketOrdersService(dataSource.getRepository(TicketOrder));
    sessions = new TicketSessionsService(
      dataSource.getRepository(TicketSession),
      dataSource.getRepository(Ticket),
    );
    payments = new PaymentsService(
      dataSource.getRepository(Payment),
      dataSource.getRepository(PaymentIpnLog),
      {} as OrdersService,
      {} as SepayGateway,
      {} as ConfigService,
      orders,
    );
  }, DATABASE_TIMEOUT_MS);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    const now = Date.now();
    session = await sessions.createSession(
      {
        eventName: 'Giải test',
        name: 'Buổi test',
        shortName: 'Test',
        venue: 'Nhà thi đấu',
        gate: 'Cổng 1',
        doorsOpenAt: new Date(now + HOUR_MS),
        startsAt: new Date(now + 2 * HOUR_MS),
        zones: [
          { code: 'VIP', name: 'VIP', note: '', price: 450_000, seatRows: 2 },
          {
            code: 'B',
            name: 'Khán đài B',
            note: '',
            price: 150_000,
            capacity: 5,
          },
        ],
      },
      new Date(now),
    );
    [vip, general] = session.zones;
  });

  // Giữ chỗ cho một fan mới (mỗi lần một user khác nhau).
  const holdSeats = (
    selection: { zoneId: number; seats?: string[]; quantity?: number },
    userId: string = randomUUID(),
    now = new Date(),
  ) =>
    orders.createOrder(
      userId,
      { ...selection, idempotencyKey: randomUUID() },
      now,
    );

  // Ghi nhận SePay đã thu `amount` cho đơn.
  const payOrder = (orderCode: string, amount: number) =>
    payments.recordPayment(
      {
        orderCode,
        transactionId: randomUUID(),
        paymentMethod: 'BANK_TRANSFER',
        amount,
      },
      { ipn: {} },
    );

  const readAvailable = async (zone: TicketZone) =>
    (
      await dataSource
        .getRepository(TicketZone)
        .findOneByOrFail({ id: zone.id })
    ).available;

  it('migration khớp entity', async () => {
    const pending = await dataSource.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((sql) => sql.query)).toEqual([]);
  });

  it('10 fan giành cùng một ghế cùng lúc → đúng 1 người được, số chỗ trừ đúng 1', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        holdSeats({ zoneId: vip.id, seats: ['A1'] }),
      ),
    );
    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures).toHaveLength(9);
    for (const failure of failures) {
      expect(failure.reason.message).toBe('SEAT_TAKEN');
    }
    expect(await readAvailable(vip)).toBe(15);
    expect((await sessions.findTakenSeats([vip.id])).get(vip.id)).toEqual([
      'A1',
    ]);
  });

  it('khu tự do 5 chỗ, 4 fan mỗi người 2 vé cùng lúc → chỉ 2 người được, không bán quá', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        holdSeats({ zoneId: general.id, quantity: 2 }),
      ),
    );
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
      2,
    );
    expect(await readAvailable(general)).toBe(1);
  });

  it('gửi lại cùng Idempotency-Key (cả khi song song) → cùng một đơn', async () => {
    const userId = randomUUID();
    const input = {
      zoneId: vip.id,
      seats: ['B1', 'B2'],
      idempotencyKey: randomUUID(),
    };
    const placed = await Promise.all(
      Array.from({ length: 4 }, () =>
        orders.createOrder(userId, input, new Date()),
      ),
    );
    expect(new Set(placed.map((order) => order.code)).size).toBe(1);
    expect(placed[0].total).toBe(2 * 450_000 + 2 * 5_000);
    expect(await readAvailable(vip)).toBe(14);
  });

  it('một fan chỉ giữ được một đơn chờ; hủy rồi thì mua lại đúng ghế đó được', async () => {
    const userId = randomUUID();
    const first = await holdSeats({ zoneId: vip.id, seats: ['A1'] }, userId);
    await expect(
      holdSeats({ zoneId: vip.id, seats: ['A2'] }, userId),
    ).rejects.toThrow('TICKET_ORDER_PENDING');
    const cancelled = await orders.cancelMyOrder(userId, first.code);
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.tickets.map((ticket) => ticket.seat)).toEqual(['A1']);
    await holdSeats({ zoneId: vip.id, seats: ['A1'] }, userId);
    expect(await readAvailable(vip)).toBe(15);
  });

  it('hủy và đặt lại cùng khu cùng lúc nhiều lần → không khóa chéo, số chỗ đúng', async () => {
    const userId = randomUUID();
    for (let round = 0; round < 10; round += 1) {
      const held = await holdSeats({ zoneId: vip.id, seats: ['A1'] }, userId);
      const [, next] = await Promise.allSettled([
        orders.cancelMyOrder(userId, held.code),
        holdSeats({ zoneId: vip.id, seats: ['A2'] }, userId),
      ]);
      if (next.status === 'fulfilled') {
        await orders.cancelMyOrder(userId, next.value.code);
      } else {
        expect(next.reason.message).toBe('TICKET_ORDER_PENDING');
      }
    }
    expect(await readAvailable(vip)).toBe(16);
  });

  it('người khác không xem, không hủy được đơn', async () => {
    const order = await holdSeats({ zoneId: vip.id, seats: ['A1'] });
    await expect(orders.getMyOrder(randomUUID(), order.code)).rejects.toThrow(
      'ORDER_NOT_FOUND',
    );
    await expect(
      orders.cancelMyOrder(randomUUID(), order.code),
    ).rejects.toThrow('ORDER_NOT_FOUND');
  });

  it('ngừng bán hoặc đã bắt đầu thì không đặt được', async () => {
    await expect(
      holdSeats(
        { zoneId: vip.id, seats: ['A1'] },
        randomUUID(),
        new Date(session.startsAt),
      ),
    ).rejects.toThrow('TICKET_NOT_ON_SALE');
    await sessions.setOnSale(session.id, false);
    await expect(holdSeats({ zoneId: vip.id, seats: ['A1'] })).rejects.toThrow(
      'TICKET_NOT_ON_SALE',
    );
  });

  it('SePay thu đủ → PAID; vé vào cửa đúng một lần kể cả hai cổng quét cùng lúc', async () => {
    const order = await holdSeats({ zoneId: vip.id, seats: ['A1'] });
    const [{ code }] = order.tickets;
    await expect(orders.checkIn(session.id, code)).rejects.toThrow(
      'TICKET_NOT_PAID',
    );
    expect(await payOrder(order.code, order.total - 1)).toBe('AMOUNT_MISMATCH');
    expect(await payOrder(order.code, order.total)).toBe('APPLIED');
    await expect(orders.checkIn(session.id + 1, code)).rejects.toThrow(
      'TICKET_WRONG_SESSION',
    );
    const scans = await Promise.allSettled([
      orders.checkIn(session.id, code),
      orders.checkIn(session.id, code),
    ]);
    expect(scans.filter(({ status }) => status === 'fulfilled')).toHaveLength(
      1,
    );
    await expect(orders.checkIn(session.id, code)).rejects.toThrow(
      'TICKET_ALREADY_USED',
    );
    await expect(
      orders.cancelOrderByAdmin(order.code, 'Đổi lịch'),
    ).rejects.toThrow('TICKET_ALREADY_USED');
  });

  it('hết 15 phút → nhả ghế; tiền về muộn → chờ hoàn tiền, không cấp lại vé', async () => {
    const order = await holdSeats({ zoneId: vip.id, seats: ['A1'] });
    const early = new Date(order.expiresAt.getTime() - 1);
    const late = new Date(order.expiresAt.getTime() + 1);
    expect(await orders.cancelExpiredOrder(order.code, early)).toBe(false);
    expect(
      (await orders.findExpiredPendingOrders(late)).map(({ code }) => code),
    ).toContain(order.code);
    expect(await orders.cancelExpiredOrder(order.code, late)).toBe(true);
    await holdSeats({ zoneId: vip.id, seats: ['A1'] });
    expect(await payOrder(order.code, order.total)).toBe(
      'LATE_REFUND_REQUIRED',
    );
    const [found] = (
      await orders.listOrders({ page: 1, limit: 1, search: order.code })
    ).items;
    expect(found.status).toBe('REFUND_PENDING');
    await expect(
      orders.checkIn(session.id, order.tickets[0].code),
    ).rejects.toThrow('TICKET_NOT_FOUND');
  });

  it('admin hủy đơn đã trả → chờ hoàn tiền, vé mất hiệu lực, hoàn xong → REFUNDED', async () => {
    const order = await holdSeats({ zoneId: vip.id, seats: ['A1'] });
    await payOrder(order.code, order.total);
    const cancelled = await orders.cancelOrderByAdmin(order.code, 'Hoãn giải');
    expect(cancelled.status).toBe('REFUND_PENDING');
    expect(await readAvailable(vip)).toBe(16);
    await expect(
      orders.checkIn(session.id, order.tickets[0].code),
    ).rejects.toThrow('TICKET_NOT_FOUND');
    expect((await orders.confirmRefund(order.code, 'FT123')).status).toBe(
      'REFUNDED',
    );
  });
});
