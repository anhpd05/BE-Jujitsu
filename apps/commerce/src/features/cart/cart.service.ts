import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { In, Repository } from 'typeorm';
import {
  CART_MAX_ITEMS,
  CART_TTL_SECONDS,
  SHIPPING_FEE_VND,
  cartRedisKey,
} from '../../common/constants';
import { ProductVariant } from '../products/entities/product-variant.entity';

// Một món trong giỏ khi trả cho app: biến thể (kèm sản phẩm) và số lượng đang giữ trong Redis.
export interface ICartLine {
  variantId: number;
  quantity: number;
  // null khi biến thể đã bị xóa khỏi cửa hàng: app hiện mờ và không cho đặt.
  variant: ProductVariant | null;
  // false khi sản phẩm/biến thể đã ngừng bán, đã xóa hoặc không đủ hàng.
  available: boolean;
}

// Toàn bộ giỏ của một fan và tiền tạm tính (chỉ tính món còn mua được).
export interface ICart {
  lines: ICartLine[];
  itemsTotal: number;
  shippingFee: number;
  total: number;
}

// Giỏ hàng của fan, lưu trong Redis (redis-commerce): hash `commerce:cart:<userId>` { id biến thể → số lượng }, hết hạn
// sau CART_TTL_SECONDS không ai đụng tới. Chỉ kiểm tồn kho khi thêm, không giữ hàng: hàng bị trừ khi đặt đơn.
// redis-commerce không ghi xuống đĩa (rules/ha-tang-docker.md) nên giỏ mất khi Redis khởi động lại.
@Injectable()
export class CartService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    @InjectRepository(ProductVariant)
    private readonly variants: Repository<ProductVariant>,
  ) {}

  // Trả giỏ của fan theo thứ tự id biến thể, kèm tiền tạm tính và cờ còn mua được của từng món.
  async getCart(userId: string): Promise<ICart> {
    const quantities = await this.readQuantities(userId);
    const variantIds = [...quantities.keys()].sort((a, b) => a - b);
    const variants = variantIds.length
      ? await this.variants.find({
          where: { id: In(variantIds) },
          relations: { product: true },
        })
      : [];
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const lines = variantIds.map((variantId) => {
      const variant = byId.get(variantId) ?? null;
      const quantity = quantities.get(variantId) ?? 0;
      return {
        variantId,
        quantity,
        variant,
        available: isBuyable(variant, quantity),
      };
    });
    const itemsTotal = lines
      .filter((line) => line.available)
      .reduce(
        (sum, line) => sum + (line.variant?.price ?? 0) * line.quantity,
        0,
      );
    return {
      lines,
      itemsTotal,
      shippingFee: itemsTotal > 0 ? SHIPPING_FEE_VND : 0,
      total: itemsTotal > 0 ? itemsTotal + SHIPPING_FEE_VND : 0,
    };
  }

  // Đặt số lượng của một biến thể trong giỏ (0 = bỏ món), trả giỏ mới. Biến thể không có hoặc ngừng bán thì 404/409,
  // vượt tồn kho thì 409 OUT_OF_STOCK, giỏ đã đủ số món tối đa thì 400 CART_FULL.
  async setItemQuantity(
    userId: string,
    variantId: number,
    quantity: number,
  ): Promise<ICart> {
    const key = cartRedisKey(userId);
    if (quantity === 0) {
      await this.redis.hDel(key, String(variantId));
      return this.getCart(userId);
    }
    const variant = await this.variants.findOne({
      where: { id: variantId },
      relations: { product: true },
    });
    if (!variant?.product) throw new NotFoundException('VARIANT_NOT_FOUND');
    if (!variant.isActive || !variant.product.isActive) {
      throw new ConflictException('VARIANT_NOT_FOR_SALE');
    }
    if (quantity > variant.stock) throw new ConflictException('OUT_OF_STOCK');

    const alreadyInCart = await this.redis.hExists(key, String(variantId));
    if (!alreadyInCart && (await this.redis.hLen(key)) >= CART_MAX_ITEMS) {
      throw new BadRequestException('CART_FULL');
    }
    await this.redis
      .multi()
      .hSet(key, String(variantId), String(quantity))
      .expire(key, CART_TTL_SECONDS)
      .exec();
    return this.getCart(userId);
  }

  // Bỏ mọi món trong giỏ của fan.
  async clearCart(userId: string): Promise<void> {
    await this.redis.del(cartRedisKey(userId));
  }

  // Số lượng từng biến thể trong giỏ (id → số lượng); giỏ trống thì Map rỗng. Dòng hỏng (không phải số) bị bỏ qua.
  async readQuantities(userId: string): Promise<Map<number, number>> {
    const fields = await this.redis.hGetAll(cartRedisKey(userId));
    const quantities = new Map<number, number>();
    for (const [field, value] of Object.entries(fields)) {
      const variantId = Number(field);
      const quantity = Number(value);
      if (
        Number.isInteger(variantId) &&
        Number.isInteger(quantity) &&
        quantity > 0
      ) {
        quantities.set(variantId, quantity);
      }
    }
    return quantities;
  }

  // Bỏ các biến thể đã đặt khỏi giỏ (gọi sau khi transaction đặt đơn đã chốt). Lỗi Redis không làm hỏng đơn đã tạo:
  // chỉ ném ra để người gọi ghi log, giỏ còn món cũ thì fan tự bỏ.
  async removeItems(userId: string, variantIds: number[]): Promise<void> {
    if (variantIds.length === 0) return;
    await this.redis.hDel(cartRedisKey(userId), variantIds.map(String));
  }
}

// Món còn mua được: biến thể và sản phẩm còn (chưa xóa), đang bán, đủ hàng cho số lượng trong giỏ.
function isBuyable(variant: ProductVariant | null, quantity: number): boolean {
  return (
    !!variant?.product &&
    variant.isActive &&
    variant.product.isActive &&
    variant.stock >= quantity
  );
}
