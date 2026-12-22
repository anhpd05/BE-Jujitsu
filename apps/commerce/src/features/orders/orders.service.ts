import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'node:crypto';
import { type EntityManager, In, Repository } from 'typeorm';
import {
  ORDER_CODE_ALPHABET,
  ORDER_CODE_PREFIX,
  ORDER_CODE_RANDOM_LENGTH,
  ORDER_EXPIRY_BATCH_SIZE,
  ORDER_PAYMENT_WINDOW_MINUTES,
  SHIPPING_FEE_VND,
} from '../../common/constants';
import type { IPage } from '../../common/types';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import { CartService } from '../cart/cart.service';
import { ProductVariant } from '../products/entities/product-variant.entity';
import { Product } from '../products/entities/product.entity';
import { ShopOrderItem } from './entities/shop-order-item.entity';
import { type OrderCanceller, ShopOrder } from './entities/shop-order.entity';
import {
  ADMIN_CANCELLABLE_STATUSES,
  ORDER_PROGRESS_STEPS,
  type IOrderCreateInput,
  type IOrderListFilter,
  type OrderProgressAction,
} from './types/orders.types';

// Đơn hàng của cửa hàng: fan đặt từ giỏ (trừ kho ngay), hủy khi chưa trả; admin duyệt, giao, hủy, xác nhận hoàn tiền.
// Mọi bước đổi trạng thái khóa dòng đơn (SELECT … FOR UPDATE) trong transaction để không đè IPN thanh toán chạy cùng lúc.
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(ShopOrder)
    private readonly orders: Repository<ShopOrder>,
    private readonly cart: CartService,
  ) {}

  // Đặt đơn từ giỏ của fan: trừ kho có điều kiện, chụp tên + giá, bỏ món đã đặt khỏi giỏ, hạn thanh toán 15 phút.
  // Cùng Idempotency-Key thì trả lại đơn cũ. Giỏ trống → 400 CART_EMPTY; món ngừng bán / thiếu hàng → 409.
  async createOrder(
    userId: string,
    input: IOrderCreateInput,
  ): Promise<ShopOrder> {
    const repeated = await this.findByIdempotencyKey(
      userId,
      input.idempotencyKey,
    );
    if (repeated) return repeated;
    try {
      const placed = await this.orders.manager.transaction((manager) =>
        this.insertOrderFromCart(manager, userId, input),
      );
      // Chỉ bỏ món khỏi giỏ khi đơn đã chốt: giỏ nằm ở Redis, không cùng transaction với đơn. Lỗi Redis ở bước này
      // không được làm hỏng đơn đã tạo (fan chỉ còn món cũ trong giỏ).
      await this.cart
        .removeItems(userId, placed.variantIds)
        .catch((err) =>
          this.logger.warn(
            `Đơn ${placed.orderId}: bỏ món khỏi giỏ lỗi: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      return this.getOrderById(placed.orderId);
    } catch (err) {
      // Hai yêu cầu cùng khóa chạy song song: bên thua trả đơn bên thắng vừa tạo.
      if (isUniqueViolation(err)) {
        const winner = await this.findByIdempotencyKey(
          userId,
          input.idempotencyKey,
        );
        if (winner) return winner;
      }
      throw err;
    }
  }

  // Trả một trang đơn của fan, mới nhất trước.
  async listMyOrders(
    userId: string,
    page: number,
    limit: number,
  ): Promise<IPage<ShopOrder>> {
    const [items, total] = await this.orders.findAndCount({
      where: { userId },
      relations: { items: true },
      order: { id: 'DESC', items: { id: 'ASC' } },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  // Trả đơn của chính fan theo mã; đơn của người khác cũng trả 404 (không lộ đơn có tồn tại).
  async getMyOrder(userId: string, code: string): Promise<ShopOrder> {
    const order = await this.getOrderByCode(code);
    if (order.userId !== userId) throw new NotFoundException('ORDER_NOT_FOUND');
    return order;
  }

  // Fan hủy đơn chưa thanh toán: trả hàng về kho; đơn đã trả tiền thì 409 ORDER_STATUS_INVALID (liên hệ BTC để hoàn).
  async cancelMyOrder(
    userId: string,
    code: string,
    reason: string | undefined,
  ): Promise<ShopOrder> {
    await this.getMyOrder(userId, code);
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (order.status !== 'PENDING_PAYMENT') {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      await this.cancelUnpaidOrder(manager, order, 'USER', reason ?? null);
    });
    return this.getOrderByCode(code);
  }

  // Fan xác nhận đã nhận hàng: DELIVERED → COMPLETED; trạng thái khác thì 409.
  async completeMyOrder(userId: string, code: string): Promise<ShopOrder> {
    await this.getMyOrder(userId, code);
    return this.progressOrder(code, 'complete', undefined);
  }

  // Trả một trang đơn cho CMS, mới nhất trước; lọc trạng thái, tìm theo mã đơn / tên / SĐT người nhận.
  async listOrders(filter: IOrderListFilter): Promise<IPage<ShopOrder>> {
    const query = this.orders
      // Alias không đặt là 'order' (từ khóa SQL): điều kiện viết tay bên dưới không tự có ngoặc kép.
      .createQueryBuilder('shopOrder')
      .leftJoinAndSelect('shopOrder.items', 'item')
      .orderBy('shopOrder.id', 'DESC')
      .addOrderBy('item.id', 'ASC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit);
    if (filter.status) {
      query.andWhere('shopOrder.status = :status', { status: filter.status });
    }
    if (filter.search) {
      query.andWhere(
        `("shopOrder"."code" ILIKE :pattern
          OR "shopOrder"."delivery_info"->>'fullName' ILIKE :pattern
          OR "shopOrder"."delivery_info"->>'phone' ILIKE :pattern)`,
        { pattern: `%${escapeLike(filter.search)}%` },
      );
    }
    const [items, total] = await query.getManyAndCount();
    return { items, total, page: filter.page, limit: filter.limit };
  }

  // Trả đơn theo mã kèm các dòng hàng; không có thì 404 ORDER_NOT_FOUND.
  async getOrderByCode(code: string): Promise<ShopOrder> {
    const order = await this.orders.findOne({
      where: { code },
      relations: { items: true },
      order: { items: { id: 'ASC' } },
    });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    return order;
  }

  // Admin đẩy đơn sang bước kế tiếp (duyệt, giao, đã giao, hoàn tất); sai trạng thái thì 409 ORDER_STATUS_INVALID.
  async progressOrder(
    code: string,
    action: OrderProgressAction,
    shippingNote: string | undefined,
  ): Promise<ShopOrder> {
    const step = ORDER_PROGRESS_STEPS[action];
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (order.status !== step.from) {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      await manager.update(
        ShopOrder,
        { id: order.id },
        {
          status: step.to,
          [step.stampedAt]: new Date(),
          ...(action === 'ship' ? { shippingNote: shippingNote ?? null } : {}),
        },
      );
    });
    return this.getOrderByCode(code);
  }

  // Admin hủy đơn (cần lý do): chưa trả tiền → CANCELLED; đã trả (PAID, APPROVED) → REFUND_PENDING. Cả hai trả hàng
  // về kho; đơn đã trả còn trừ lại số đã bán. Đơn đang giao trở đi thì 409.
  async cancelOrderByAdmin(code: string, reason: string): Promise<ShopOrder> {
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (!ADMIN_CANCELLABLE_STATUSES.includes(order.status)) {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      if (order.status === 'PENDING_PAYMENT') {
        await this.cancelUnpaidOrder(manager, order, 'ADMIN', reason);
        return;
      }
      await restoreStock(manager, order.id, { undoSold: true });
      await manager.update(
        ShopOrder,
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

  // Admin xác nhận đã chuyển khoản hoàn tiền (ghi mã giao dịch): REFUND_PENDING → REFUNDED; trạng thái khác thì 409.
  async confirmRefund(code: string, refundNote: string): Promise<ShopOrder> {
    await this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (order.status !== 'REFUND_PENDING') {
        throw new ConflictException('ORDER_STATUS_INVALID');
      }
      await manager.update(
        ShopOrder,
        { id: order.id },
        { status: 'REFUNDED', refundedAt: new Date(), refundNote },
      );
    });
    return this.getOrderByCode(code);
  }

  // Các đơn chờ thanh toán đã quá hạn (mã + hạn, cũ nhất trước, tối đa một lô) cho job hết hạn xử lý.
  async findExpiredPendingOrders(
    now: Date,
  ): Promise<Pick<ShopOrder, 'code' | 'expiresAt'>[]> {
    const orders = await this.orders
      .createQueryBuilder('shopOrder')
      .select(['shopOrder.id', 'shopOrder.code', 'shopOrder.expiresAt'])
      .where('shopOrder.status = :status', { status: 'PENDING_PAYMENT' })
      .andWhere('shopOrder.expiresAt < :now', { now })
      .orderBy('shopOrder.expiresAt', 'ASC')
      .take(ORDER_EXPIRY_BATCH_SIZE)
      .getMany();
    return orders.map(({ code, expiresAt }) => ({ code, expiresAt }));
  }

  // Hủy một đơn hết giờ thanh toán (SYSTEM) và trả hàng về kho; đơn đã đổi trạng thái hoặc chưa tới hạn thì bỏ qua.
  async cancelExpiredOrder(code: string, now: Date): Promise<boolean> {
    return this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (order.status !== 'PENDING_PAYMENT' || order.expiresAt >= now) {
        return false;
      }
      await this.cancelUnpaidOrder(
        manager,
        order,
        'SYSTEM',
        'Hết thời gian thanh toán',
      );
      return true;
    });
  }

  // Đơn quá hạn mà SePay đã thu tiền nhưng vẫn chưa PAID (khoản thu lệch số tiền đơn): hủy (SYSTEM), trả hàng về kho rồi
  // chuyển REFUND_PENDING để admin hoàn tiền. Đơn đã đổi trạng thái (IPN hay job vừa ghi PAID) hoặc chưa tới hạn thì bỏ qua.
  async refundUnmatchedPayment(code: string, now: Date): Promise<boolean> {
    return this.orders.manager.transaction(async (manager) => {
      const order = await lockOrderByCode(manager, code);
      if (order.status !== 'PENDING_PAYMENT' || order.expiresAt >= now) {
        return false;
      }
      await this.cancelUnpaidOrder(
        manager,
        order,
        'SYSTEM',
        'SePay đã thu nhưng số tiền không khớp đơn, cần hoàn',
      );
      await manager.update(
        ShopOrder,
        { id: order.id },
        { status: 'REFUND_PENDING', paidAt: now },
      );
      return true;
    });
  }

  // Ghi đơn sang PAID trong transaction của IPN (đơn đã khóa): cộng số đã bán của biến thể và sản phẩm.
  async markPaid(manager: EntityManager, order: ShopOrder): Promise<void> {
    const items = await manager.findBy(ShopOrderItem, { orderId: order.id });
    for (const item of items) {
      await manager.increment(
        ProductVariant,
        { id: item.variantId },
        'sold',
        item.quantity,
      );
      const variant = await manager.findOne(ProductVariant, {
        where: { id: item.variantId },
        withDeleted: true,
      });
      if (variant) {
        await manager.increment(
          Product,
          { id: variant.productId },
          'totalSold',
          item.quantity,
        );
      }
    }
    await manager.update(
      ShopOrder,
      { id: order.id },
      { status: 'PAID', paidAt: new Date() },
    );
  }

  // Ghi đơn đã hủy mà tiền vẫn về (thanh toán muộn) sang REFUND_PENDING trong transaction của IPN: hàng đã trả kho lúc
  // hủy nên không đụng kho, admin hoàn tiền thủ công.
  async markLatePaymentForRefund(
    manager: EntityManager,
    order: ShopOrder,
  ): Promise<void> {
    await manager.update(
      ShopOrder,
      { id: order.id },
      {
        status: 'REFUND_PENDING',
        paidAt: new Date(),
        cancelReason: `${order.cancelReason ?? 'Đơn đã hủy'} · tiền về sau khi hủy, cần hoàn`,
      },
    );
  }

  // Tạo đơn trong transaction: đọc giỏ (Redis), trừ kho từng món (thứ tự theo id để hai đơn không khóa chéo), ghi đơn +
  // dòng hàng. Trả id đơn và các biến thể đã đặt (để bỏ khỏi giỏ sau khi transaction chốt).
  private async insertOrderFromCart(
    manager: EntityManager,
    userId: string,
    input: IOrderCreateInput,
  ): Promise<{ orderId: number; variantIds: number[] }> {
    const inCart = await this.cart.readQuantities(userId);
    // Chỉ đặt các biến thể fan chọn (không chọn thì cả giỏ); biến thể được chọn mà không có trong giỏ bị bỏ qua.
    const chosen = [...inCart.entries()]
      .filter(
        ([variantId]) =>
          !input.variantIds || input.variantIds.includes(variantId),
      )
      .sort(([a], [b]) => a - b);
    if (chosen.length === 0) throw new BadRequestException('CART_EMPTY');

    const variants = await manager.find(ProductVariant, {
      where: { id: In(chosen.map(([variantId]) => variantId)) },
      relations: { product: true },
    });
    const variantById = new Map(
      variants.map((variant) => [variant.id, variant]),
    );
    const lines = chosen.map(([variantId, quantity]) => {
      const variant = variantById.get(variantId);
      if (!variant?.product || !variant.isActive || !variant.product.isActive) {
        throw new ConflictException('VARIANT_NOT_FOR_SALE');
      }
      return { variant, quantity };
    });
    for (const { variant, quantity } of lines) {
      await takeStock(manager, variant.id, quantity);
    }

    const itemsTotal = lines.reduce(
      (sum, { variant, quantity }) => sum + variant.price * quantity,
      0,
    );
    const now = new Date();
    const order = await manager.save(
      manager.create(ShopOrder, {
        code: generateOrderCode(now),
        userId,
        status: 'PENDING_PAYMENT',
        itemsTotal,
        shippingFee: SHIPPING_FEE_VND,
        total: itemsTotal + SHIPPING_FEE_VND,
        deliveryInfo: input.deliveryInfo,
        idempotencyKey: input.idempotencyKey,
        expiresAt: paymentDeadline(now),
      }),
    );
    await manager.save(
      lines.map(({ variant, quantity }) =>
        manager.create(ShopOrderItem, {
          orderId: order.id,
          variantId: variant.id,
          productName: variant.product.name,
          variantName: variant.name,
          unitPrice: variant.price,
          quantity,
        }),
      ),
    );
    return {
      orderId: order.id,
      variantIds: lines.map(({ variant }) => variant.id),
    };
  }

  // Hủy đơn chưa thanh toán (đơn đã khóa): trả hàng về kho, ghi ai hủy và lý do.
  private async cancelUnpaidOrder(
    manager: EntityManager,
    order: ShopOrder,
    cancelledBy: OrderCanceller,
    reason: string | null,
  ): Promise<void> {
    await restoreStock(manager, order.id, { undoSold: false });
    await manager.update(
      ShopOrder,
      { id: order.id },
      {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledBy,
        cancelReason: reason,
      },
    );
  }

  // Đơn đã tạo với cùng (fan, Idempotency-Key), kèm dòng hàng; không có thì null.
  private async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<ShopOrder | null> {
    return this.orders.findOne({
      where: { userId, idempotencyKey },
      relations: { items: true },
      order: { items: { id: 'ASC' } },
    });
  }

  // Trả đơn theo id kèm dòng hàng (đơn vừa tạo nên luôn có).
  private async getOrderById(id: number): Promise<ShopOrder> {
    const order = await this.orders.findOne({
      where: { id },
      relations: { items: true },
      order: { items: { id: 'ASC' } },
    });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    return order;
  }
}

// Khóa dòng đơn theo mã trong transaction (SELECT … FOR UPDATE) để đọc trạng thái rồi đổi mà không bị IPN chen giữa.
export async function lockOrderByCode(
  manager: EntityManager,
  code: string,
): Promise<ShopOrder> {
  const order = await manager.findOne(ShopOrder, {
    where: { code },
    lock: { mode: 'pessimistic_write' },
  });
  if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
  return order;
}

// Trừ kho có điều kiện: chỉ trừ khi biến thể còn bán và đủ hàng. Không trừ được thì 409 OUT_OF_STOCK, transaction hủy.
async function takeStock(
  manager: EntityManager,
  variantId: number,
  quantity: number,
): Promise<void> {
  const result = await manager
    .createQueryBuilder()
    .update(ProductVariant)
    .set({ stock: () => 'stock - :quantity' })
    .where('id = :variantId', { variantId })
    .andWhere('deleted_at IS NULL')
    .andWhere('is_active = true')
    .andWhere('stock >= :quantity')
    .setParameter('quantity', quantity)
    .execute();
  if (result.affected !== 1) throw new ConflictException('OUT_OF_STOCK');
}

// Trả hàng của đơn về kho (kể cả biến thể đã ngừng bán); undoSold = trừ lại số đã bán khi đơn từng được thanh toán.
async function restoreStock(
  manager: EntityManager,
  orderId: number,
  options: { undoSold: boolean },
): Promise<void> {
  const items = await manager.findBy(ShopOrderItem, { orderId });
  for (const item of items) {
    await manager.increment(
      ProductVariant,
      { id: item.variantId },
      'stock',
      item.quantity,
    );
    if (!options.undoSold) continue;
    await manager.decrement(
      ProductVariant,
      { id: item.variantId },
      'sold',
      item.quantity,
    );
    const variant = await manager.findOne(ProductVariant, {
      where: { id: item.variantId },
      withDeleted: true,
    });
    if (variant) {
      await manager.decrement(
        Product,
        { id: variant.productId },
        'totalSold',
        item.quantity,
      );
    }
  }
}

// Hạn thanh toán: bây giờ + ORDER_PAYMENT_WINDOW_MINUTES phút.
export function paymentDeadline(now: Date): Date {
  return new Date(now.getTime() + ORDER_PAYMENT_WINDOW_MINUTES * 60_000);
}

// Mã đơn dạng tiền tố (DH đơn hàng, VE đơn vé) + yymmdd + 8 ký tự ngẫu nhiên (bảng chữ không có 0/O, 1/I để fan đọc qua điện thoại không nhầm).
export function generateOrderCode(
  now: Date,
  prefix = ORDER_CODE_PREFIX,
): string {
  const yymmdd = now.toISOString().slice(2, 10).replace(/-/g, '');
  let random = '';
  for (let i = 0; i < ORDER_CODE_RANDOM_LENGTH; i += 1) {
    random += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
  }
  return `${prefix}${yymmdd}${random}`;
}
