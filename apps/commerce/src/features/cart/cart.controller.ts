import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
} from '@nestjs/common';
import { CurrentUser, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { CartService, type ICart } from './cart.service';
import { SetCartItemDto } from './dto/set-cart-item.dto';

// Giỏ hàng của fan đang đăng nhập (token fan của identity).
@Controller('me/cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  // Trả giỏ hàng kèm tiền tạm tính; món ngừng bán / hết hàng có available=false và không tính tiền.
  @UserRoute()
  @Get()
  async getCart(@CurrentUser() user: IAuthUser) {
    return toCartResponse(await this.cart.getCart(user.id));
  }

  // Đặt số lượng một món (0 = bỏ khỏi giỏ), trả giỏ mới; vượt tồn kho thì 409 OUT_OF_STOCK.
  @UserRoute()
  @Put('items/:variantId')
  async setItemQuantity(
    @CurrentUser() user: IAuthUser,
    @Param('variantId', ParseDbIdPipe) variantId: number,
    @Body() dto: SetCartItemDto,
  ) {
    return toCartResponse(
      await this.cart.setItemQuantity(user.id, variantId, dto.quantity),
    );
  }

  // Bỏ mọi món trong giỏ, trả 204.
  @UserRoute()
  @Delete()
  @HttpCode(204)
  async clearCart(@CurrentUser() user: IAuthUser) {
    await this.cart.clearCart(user.id);
  }
}

// Đổi giỏ sang response (snake_case): mỗi món có giá hiện tại, tồn kho và cờ còn mua được.
function toCartResponse(cart: ICart) {
  return {
    items: cart.lines.map(({ item, available }) => ({
      variant_id: item.variantId,
      product_id: item.variant?.productId ?? null,
      product_name: item.variant?.product.name ?? null,
      variant_name: item.variant?.name ?? null,
      image_url: item.variant?.product.imageUrl ?? null,
      price: item.variant?.price ?? null,
      stock: item.variant?.stock ?? 0,
      quantity: item.quantity,
      line_total:
        available && item.variant ? item.variant.price * item.quantity : 0,
      available,
    })),
    items_total: cart.itemsTotal,
    shipping_fee: cart.shippingFee,
    total: cart.total,
  };
}
