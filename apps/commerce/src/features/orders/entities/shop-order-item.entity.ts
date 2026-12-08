import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  NAME_MAX_LENGTH,
  VARIANT_NAME_MAX_LENGTH,
} from '../../../common/constants';
import { ProductVariant } from '../../products/entities/product-variant.entity';
import { ShopOrder } from './shop-order.entity';

// Một dòng hàng của đơn. Tên và giá chụp lại lúc đặt: sửa sản phẩm sau đó không làm đổi đơn cũ.
@Entity('shop_order_items')
@Index('idx_shop_order_items_order_id', ['orderId'])
export class ShopOrderItem extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'order_id' })
  orderId!: number;

  @ManyToOne(() => ShopOrder, (order) => order.items, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_shop_order_items_order',
  })
  order!: Relation<ShopOrder>;

  // Biến thể đã bán; cần để trả hàng về kho khi đơn hủy và cộng số đã bán khi đơn được thanh toán.
  @Column({ name: 'variant_id' })
  variantId!: number;

  @ManyToOne(() => ProductVariant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'variant_id',
    foreignKeyConstraintName: 'fk_shop_order_items_variant',
  })
  variant!: Relation<ProductVariant>;

  @Column({ name: 'product_name', length: NAME_MAX_LENGTH })
  productName!: string;

  @Column({ name: 'variant_name', length: VARIANT_NAME_MAX_LENGTH })
  variantName!: string;

  @Column({ name: 'unit_price', type: 'integer' })
  unitPrice!: number;

  @Column({ type: 'integer' })
  quantity!: number;
}
