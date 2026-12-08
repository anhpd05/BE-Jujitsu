import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductVariant } from './entities/product-variant.entity';
import { Product } from './entities/product.entity';
import {
  AdminProductsController,
  AdminVariantsController,
  PublicProductsController,
} from './products.controller';
import { ProductsService } from './products.service';

// Sản phẩm và biến thể. Export TypeOrmModule để cart, orders inject Repository<ProductVariant> (kiểm, trừ kho).
@Module({
  imports: [TypeOrmModule.forFeature([Product, ProductVariant])],
  controllers: [
    PublicProductsController,
    AdminProductsController,
    AdminVariantsController,
  ],
  providers: [ProductsService],
  exports: [TypeOrmModule],
})
export class ProductsModule {}
