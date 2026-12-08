import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { CART_MAX_ITEMS, SHIPPING_FEE_VND } from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import { ProductVariant } from '../products/entities/product-variant.entity';
import { CartItem } from './entities/cart-item.entity';

// Một món trong giỏ khi trả cho app: kèm giá hiện tại, tồn kho và còn mua được không.
export interface ICartLine {
  item: CartItem;
  // false khi sản phẩm/biến thể đã ngừng bán, đã xóa hoặc không đủ hàng: app hiện mờ và không cho đặt.
  available: boolean;
}

// Toàn bộ giỏ của một fan và tiền tạm tính (chỉ tính món còn mua được).
export interface ICart {
  lines: ICartLine[];
  itemsTotal: number;
  shippingFee: number;
  total: number;
}

// Giỏ hàng của fan, lưu trên server (đổi máy vẫn còn). Chỉ kiểm tồn kho khi thêm, không giữ hàng: hàng bị trừ khi đặt đơn.
@Injectable()
export class CartService {
  constructor(
    @InjectRepository(CartItem)
    private readonly cartItems: Repository<CartItem>,
    @InjectRepository(ProductVariant)
    private readonly variants: Repository<ProductVariant>,
  ) {}

  // Trả giỏ của fan, món thêm trước đứng trước, kèm tiền tạm tính và cờ còn mua được của từng món.
  async getCart(userId: string): Promise<ICart> {
    const items = await this.cartItems.find({
      where: { userId },
      relations: { variant: { product: true } },
      order: { id: 'ASC' },
    });
    const lines = items.map((item) => ({ item, available: isBuyable(item) }));
    const itemsTotal = lines
      .filter((line) => line.available)
      .reduce(
        (sum, { item }) => sum + (item.variant?.price ?? 0) * item.quantity,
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
    const existing = await this.cartItems.findOneBy({ userId, variantId });
    if (quantity === 0) {
      if (existing) await this.cartItems.softDelete({ id: existing.id });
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

    if (existing) {
      await this.cartItems.update(
        { id: existing.id, deletedAt: IsNull() },
        { quantity },
      );
      return this.getCart(userId);
    }
    if ((await this.cartItems.countBy({ userId })) >= CART_MAX_ITEMS) {
      throw new BadRequestException('CART_FULL');
    }
    try {
      await this.cartItems.insert({ userId, variantId, quantity });
    } catch (err) {
      // Hai yêu cầu thêm cùng món chạy song song: bên thua sửa số lượng của dòng bên thắng vừa tạo.
      if (!isUniqueViolation(err)) throw err;
      await this.cartItems.update(
        { userId, variantId, deletedAt: IsNull() },
        { quantity },
      );
    }
    return this.getCart(userId);
  }

  // Bỏ mọi món trong giỏ của fan.
  async clearCart(userId: string): Promise<void> {
    await this.cartItems.softDelete({ userId });
  }
}

// Món còn mua được: biến thể và sản phẩm còn (chưa xóa), đang bán, đủ hàng cho số lượng trong giỏ.
function isBuyable(item: CartItem): boolean {
  const variant = item.variant;
  return (
    !!variant?.product &&
    variant.isActive &&
    variant.product.isActive &&
    variant.stock >= item.quantity
  );
}
