import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';

// Giỏ hàng của fan (Redis, REDIS_CLIENT từ RedisModule global). ProductsModule export Repository<ProductVariant> để
// kiểm biến thể khi thêm vào giỏ. Export CartService để orders đọc giỏ khi đặt và bỏ món đã đặt khỏi giỏ.
@Module({
  imports: [ProductsModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
