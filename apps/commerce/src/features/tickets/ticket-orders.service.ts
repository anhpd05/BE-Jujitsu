import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  type FindOptionsWhere,
  ILike,
  In,
  LessThan,
  Repository,
} from 'typeorm';
import {
  ORDER_EXPIRY_BATCH_SIZE,
  TICKET_ORDER_CODE_PREFIX,
  TICKET_SERVICE_FEE_VND,
} from '../../common/constants';
import type { IPage } from '../../common/types';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import type { OrderCanceller } from '../orders/entities/shop-order.entity';
import { generateOrderCode, paymentDeadline } from '../orders/orders.service';
import { TicketOrder } from './entities/ticket-order.entity';
import { TicketZone } from './entities/ticket-zone.entity';
import { Ticket } from './entities/ticket.entity';
import { generateTicketCode, resolveSeats } from './ticket-codes';
import type {
  ITicketOrderCreateInput,
  ITicketOrderListFilter,
} from './types/tickets.types';

// Quan hệ cần để dựng response đơn vé.
const ORDER_RELATIONS = { zone: { session: true }, tickets: true } as const;

// Đơn vé: fan giữ chỗ (15 phút), hủy khi chưa trả; IPN ghi PAID; hết hạn thì nhả chỗ; admin hủy, hoàn tiền; soát vé.
// Thứ tự khóa luôn là đơn trước, khu sau, để đặt vé và hủy đơn chạy cùng lúc không khóa chéo nhau.
@Injectable()
export class TicketOrdersService {
  constructor(
    @InjectRepository(TicketOrder)
    private readonly orders: Repository<TicketOrder>,
  ) {}

  // Giữ chỗ và tạo đơn chờ thanh toán. Cùng Idempotency-Key thì trả lại đơn cũ. Đang có đơn chờ khác → 409
  // TICKET_ORDER_PENDING; ghế có người giữ → 409 SEAT_TAKEN; hết chỗ → 409 TICKET_SOLD_OUT.
  async createOrder(
    userId: string,
    input: ITicketOrderCreateInput,
    now: Date,
  ): Promise<TicketOrder> {
    const { idempotencyKey } = input;
    const repeated = await this.findOrder({ userId, idempotencyKey });
    if (repeated) return repeated;
    try {
      const code = await this.orders.manager.transaction((manager) =>
        this.insertOrder(manager, userId, input, now),
      );
      return await this.getOrderByCode(code);
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Hai yêu cầu cùng khóa chạy song song: bên thua trả đơn bên thắng vừa tạo. Không phải trùng khóa thì fan đang có
      // một đơn chờ thanh toán (uq_ticket_orders_user_pending).
      const winner = await this.findOrder({ userId, idempotencyKey });
      if (winner) return winner;
      throw new ConflictException('TICKET_ORDER_PENDING');
    }
  }

  // Một trang đơn vé của fan, mới nhất trước.
  async listMyOrders(
    userId: string,
    page: number,
    limit: number,
  ): Promise<IPage<TicketOrder>> {
    return this.findPage({ userId }, page, limit);
  }

  // Đơn của chính fan; đơn của người khác cũng trả 404 (không lộ đơn có tồn tại).
  async getMyOrder(userId: string, code: string): Promise<TicketOrder> {
    const order = await this.findOrder({ userId, code });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    return order;
  }

  // Fan hủy đơn chưa thanh toán, nhả chỗ ngay; đơn đã trả tiền thì 409.
  async cancelMyOrder(userId: string, code: string): Promise<TicketOrder> {
    await this.getMyOrder(userId, code);
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockTicketOrderByCode(manager, code);
      if (order.status !== 'PENDING_PAYMENT') {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      await this.cancelUnpaidOrder(manager, order, 'USER', null);
    });
    return this.getOrderByCode(code);
  }

  // Một trang đơn vé cho CMS; lọc trạng thái, tìm theo mã đơn.
  async listOrders(
    filter: ITicketOrderListFilter,
  ): Promise<IPage<TicketOrder>> {
    return this.findPage(
      {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.search
          ? { code: ILike(`%${escapeLike(filter.search)}%`) }
          : {}),
      },
      filter.page,
      filter.limit,
    );
  }

  // Admin hủy đơn (cần lý do) và nhả chỗ: chưa trả → CANCELLED, đã trả → REFUND_PENDING. Đã có người vào cửa bằng vé
  // của đơn thì 409 TICKET_ALREADY_USED.
  async cancelOrderByAdmin(code: string, reason: string): Promise<TicketOrder> {
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockTicketOrderByCode(manager, code);
      if (order.status === 'PENDING_PAYMENT') {
        await this.cancelUnpaidOrder(manager, order, 'ADMIN', reason);
        return;
      }
      if (order.status !== 'PAID') {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      const tickets = await manager.findBy(Ticket, { orderId: order.id });
      if (tickets.some((ticket) => ticket.usedAt !== null)) {
        throw new ConflictException('TICKET_ALREADY_USED');
      }
      await releaseSeats(manager, order);
      await manager.update(
        TicketOrder,
        { id: order.id },
        {
          status: 'REFUND_PENDING',
          cancelledAt: new Date(),
          cancelledBy: 'ADMIN',
          cancelReason: reason,
        },
      );
    });
    return this.getOrderByCode(code);
  }

  // Admin xác nhận đã chuyển khoản hoàn tiền: REFUND_PENDING → REFUNDED; trạng thái khác thì 409.
  async confirmRefund(code: string, refundNote: string): Promise<TicketOrder> {
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockTicketOrderByCode(manager, code);
      if (order.status !== 'REFUND_PENDING') {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      await manager.update(
        TicketOrder,
        { id: order.id },
        { status: 'REFUNDED', refundedAt: new Date(), refundNote },
      );
    });
    return this.getOrderByCode(code);
  }

  // Soát vé: đánh dấu vé đã dùng và trả vé kèm khu. Mã lạ hoặc đã hủy → 404 TICKET_NOT_FOUND; đơn chưa trả tiền → 409
  // TICKET_NOT_PAID; sai buổi → 409 TICKET_WRONG_SESSION; quét lần hai → 409 TICKET_ALREADY_USED.
  async checkIn(sessionId: number, code: string): Promise<Ticket> {
    return this.orders.manager.transaction(async (manager) => {
      const found = await manager.findOneBy(Ticket, { code });
      if (!found) throw new NotFoundException('TICKET_NOT_FOUND');
      // Khóa đơn rồi mới đọc lại vé: hai cổng quét cùng lúc, hoặc admin đang hủy đơn, phải chờ nhau.
      const order = await manager.findOne(TicketOrder, {
        where: { id: found.orderId },
        lock: { mode: 'pessimistic_write' },
      });
      const ticket = await manager.findOne(Ticket, {
        where: { id: found.id },
        relations: { zone: { session: true } },
      });
      if (!order || !ticket) throw new NotFoundException('TICKET_NOT_FOUND');
      if (order.status !== 'PAID') {
        throw new ConflictException('TICKET_NOT_PAID');
      }
      if (ticket.zone.sessionId !== sessionId) {
        throw new ConflictException('TICKET_WRONG_SESSION');
      }
      if (ticket.usedAt) throw new ConflictException('TICKET_ALREADY_USED');
      ticket.usedAt = new Date();
      await manager.update(
        Ticket,
        { id: ticket.id },
        { usedAt: ticket.usedAt },
      );
      return ticket;
    });
  }

  // Các đơn chờ thanh toán đã quá hạn, cũ nhất trước, tối đa một lô, cho job hết hạn.
  async findExpiredPendingOrders(
    now: Date,
  ): Promise<Pick<TicketOrder, 'code' | 'expiresAt'>[]> {
    return this.orders.find({
      where: { status: 'PENDING_PAYMENT', expiresAt: LessThan(now) },
      select: { id: true, code: true, expiresAt: true },
      order: { expiresAt: 'ASC' },
      take: ORDER_EXPIRY_BATCH_SIZE,
    });
  }

  // Hủy một đơn hết giờ thanh toán và nhả chỗ; đơn đã đổi trạng thái hoặc chưa tới hạn thì bỏ qua.
  async cancelExpiredOrder(code: string, now: Date): Promise<boolean> {
    return this.closeExpiredOrder(code, now, 'Hết thời gian thanh toán', false);
  }

  // Đơn quá hạn mà SePay đã thu lệch số tiền: nhả chỗ rồi chuyển REFUND_PENDING để admin hoàn tiền.
  async refundUnmatchedPayment(code: string, now: Date): Promise<boolean> {
    return this.closeExpiredOrder(
      code,
      now,
      'SePay đã thu nhưng số tiền không khớp đơn, cần hoàn',
      true,
    );
  }

  // Ghi đơn sang PAID trong transaction của IPN (đơn đã khóa); vé của đơn dùng được từ lúc này.
  async markPaid(manager: EntityManager, order: TicketOrder): Promise<void> {
    await manager.update(
      TicketOrder,
      { id: order.id },
      { status: 'PAID', paidAt: new Date() },
    );
  }

  // Tiền về khi đơn đã hủy: chỗ đã nhả nên không cấp lại vé, chuyển chờ hoàn tiền.
  async markLatePaymentForRefund(
    manager: EntityManager,
    order: TicketOrder,
  ): Promise<void> {
    await manager.update(
      TicketOrder,
      { id: order.id },
      {
        status: 'REFUND_PENDING',
        paidAt: new Date(),
        cancelReason: `${order.cancelReason ?? 'Đơn đã hủy'} · tiền về sau khi hủy, cần hoàn`,
      },
    );
  }

  // Tạo đơn và vé trong transaction, trả mã đơn.
  private async insertOrder(
    manager: EntityManager,
    userId: string,
    input: ITicketOrderCreateInput,
    now: Date,
  ): Promise<string> {
    // Bước 1: kiểm buổi còn bán và chỗ chọn hợp lệ.
    const zone = await manager.findOne(TicketZone, {
      where: { id: input.zoneId },
      relations: { session: true },
    });
    if (!zone?.session) throw new NotFoundException('TICKET_ZONE_NOT_FOUND');
    if (!zone.session.isOnSale || zone.session.startsAt <= now) {
      throw new ConflictException('TICKET_NOT_ON_SALE');
    }
    const seats = resolveSeats(zone.seatRows, input);
    if (!seats) throw new BadRequestException('TICKET_SELECTION_INVALID');

    // Bước 2: ghi đơn trước khi khóa khu (đúng thứ tự khóa đơn → khu).
    const quantity = seats.length;
    const serviceFee = TICKET_SERVICE_FEE_VND * quantity;
    const order = await manager.save(
      manager.create(TicketOrder, {
        code: generateOrderCode(now, TICKET_ORDER_CODE_PREFIX),
        userId,
        zoneId: zone.id,
        status: 'PENDING_PAYMENT',
        quantity,
        unitPrice: zone.price,
        serviceFee,
        total: zone.price * quantity + serviceFee,
        idempotencyKey: input.idempotencyKey,
        expiresAt: paymentDeadline(now),
      }),
    );

    // Bước 3: trừ chỗ có điều kiện. UPDATE này khóa dòng khu tới hết transaction nên bước kiểm ghế bên dưới không bị chen.
    const taken = await manager
      .createQueryBuilder()
      .update(TicketZone)
      .set({ available: () => 'available - :quantity' })
      .where('id = :zoneId', { zoneId: zone.id })
      .andWhere('available >= :quantity')
      .setParameter('quantity', quantity)
      .execute();
    if (taken.affected !== 1) throw new ConflictException('TICKET_SOLD_OUT');

    // Bước 4: ghế còn trống thì ghi vé.
    const chosenSeats = seats.filter((seat) => seat !== null);
    if (
      chosenSeats.length > 0 &&
      (await manager.existsBy(Ticket, {
        zoneId: zone.id,
        seat: In(chosenSeats),
      }))
    ) {
      throw new ConflictException('SEAT_TAKEN');
    }
    await manager.save(
      seats.map((seat) =>
        manager.create(Ticket, {
          orderId: order.id,
          zoneId: zone.id,
          seat,
          code: generateTicketCode(),
        }),
      ),
    );
    return order.code;
  }

  // Đóng một đơn quá hạn chưa PAID; `collected` = SePay đã thu tiền nên phải hoàn.
  private async closeExpiredOrder(
    code: string,
    now: Date,
    reason: string,
    collected: boolean,
  ): Promise<boolean> {
    return this.orders.manager.transaction(async (manager) => {
      const order = await lockTicketOrderByCode(manager, code);
      if (order.status !== 'PENDING_PAYMENT' || order.expiresAt >= now) {
        return false;
      }
      await this.cancelUnpaidOrder(manager, order, 'SYSTEM', reason);
      if (collected) {
        await manager.update(
          TicketOrder,
          { id: order.id },
          { status: 'REFUND_PENDING', paidAt: now },
        );
      }
      return true;
    });
  }

  // Hủy đơn chưa thanh toán (đơn đã khóa): nhả chỗ, ghi ai hủy và lý do.
  private async cancelUnpaidOrder(
    manager: EntityManager,
    order: TicketOrder,
    cancelledBy: OrderCanceller,
    reason: string | null,
  ): Promise<void> {
    await releaseSeats(manager, order);
    await manager.update(
      TicketOrder,
      { id: order.id },
      {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledBy,
        cancelReason: reason,
      },
    );
  }

  // Một trang đơn kèm buổi, khu, vé (cả vé đã nhả để đơn hủy vẫn hiện đúng ghế).
  private async findPage(
    where: FindOptionsWhere<TicketOrder>,
    page: number,
    limit: number,
  ): Promise<IPage<TicketOrder>> {
    const [items, total] = await this.orders.findAndCount({
      where,
      relations: ORDER_RELATIONS,
      withDeleted: true,
      order: { id: 'DESC', tickets: { id: 'ASC' } },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  private async findOrder(
    where: FindOptionsWhere<TicketOrder>,
  ): Promise<TicketOrder | null> {
    return this.orders.findOne({
      where,
      relations: ORDER_RELATIONS,
      withDeleted: true,
      order: { tickets: { id: 'ASC' } },
    });
  }

  private async getOrderByCode(code: string): Promise<TicketOrder> {
    const order = await this.findOrder({ code });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    return order;
  }
}

// Khóa dòng đơn vé theo mã trong transaction để IPN, job hết hạn và fan hủy không đè nhau.
export async function lockTicketOrderByCode(
  manager: EntityManager,
  code: string,
): Promise<TicketOrder> {
  const order = await manager.findOne(TicketOrder, {
    where: { code },
    lock: { mode: 'pessimistic_write' },
  });
  if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
  return order;
}

// Nhả chỗ của đơn: xóa mềm vé (ghế mua lại được, mã QR hết hiệu lực) và cộng lại số chỗ của khu.
async function releaseSeats(
  manager: EntityManager,
  order: TicketOrder,
): Promise<void> {
  await manager.softDelete(Ticket, { orderId: order.id });
  await manager.increment(
    TicketZone,
    { id: order.zoneId },
    'available',
    order.quantity,
  );
}
