import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CartModule } from '../cart/cart.module';
import { ProductsModule } from '../products/products.module';
import { ShopOrderItem } from './entities/shop-order-item.entity';
import { ShopOrder } from './entities/shop-order.entity';
import { AdminOrdersController, MyOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

// Đơn hàng. Cần giỏ (đọc món, bỏ món đã đặt) và biến thể (trừ, trả kho). Export OrdersService để payments ghi đơn đã
// thanh toán (IPN) và job hết hạn hủy đơn.
@Module({
  imports: [
    TypeOrmModule.forFeature([ShopOrder, ShopOrderItem]),
    CartModule,
    ProductsModule,
  ],
  controllers: [MyOrdersController, AdminOrdersController],
  providers: [OrdersService],
  exports: [OrdersService, TypeOrmModule],
})
export class OrdersModule {}
