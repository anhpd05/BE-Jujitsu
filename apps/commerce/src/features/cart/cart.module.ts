import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductsModule } from '../products/products.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { CartItem } from './entities/cart-item.entity';

// Giỏ hàng của fan. ProductsModule export Repository<ProductVariant> để kiểm biến thể khi thêm vào giỏ.
// Export CartService + TypeOrmModule để orders đọc giỏ khi đặt và bỏ món đã đặt khỏi giỏ.
@Module({
  imports: [TypeOrmModule.forFeature([CartItem]), ProductsModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService, TypeOrmModule],
})
export class CartModule {}
