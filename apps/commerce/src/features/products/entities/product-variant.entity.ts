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
import { VARIANT_NAME_MAX_LENGTH } from '../../../common/constants';
import { Product } from './product.entity';

// Một biến thể bán được của sản phẩm (size S, màu đỏ…): có giá và tồn kho riêng.
// Tên biến thể không trùng trong cùng sản phẩm (biến thể chưa xóa; so không phân biệt hoa thường): index
// uq_product_variants_product_name_ci trên lower("name") tạo ở migration VariantNameUniquePerProduct. Decorator không
// khai được biểu thức, nên chỉ khai tên với synchronize: false để migration-generate bỏ qua, không sinh lệnh DROP.
@Entity('product_variants')
@Index('idx_product_variants_product_id', ['productId'])
@Index('uq_product_variants_product_name_ci', { synchronize: false })
export class ProductVariant extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'product_id' })
  productId!: number;

  // RESTRICT: không xóa cứng được sản phẩm còn biến thể (xóa mềm thì service tự kiểm).
  @ManyToOne(() => Product, (product) => product.variants, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'product_id',
    foreignKeyConstraintName: 'fk_product_variants_product',
  })
  product!: Relation<Product>;

  @Column({ length: VARIANT_NAME_MAX_LENGTH })
  name!: string;

  @Column({ type: 'integer' })
  price!: number;

  // Giá gạch ngang hiển thị; null = không giảm giá.
  @Column({ name: 'display_price', type: 'integer', nullable: true })
  displayPrice!: number | null;

  // Tồn kho còn bán được: trừ ngay khi fan đặt đơn, cộng lại khi đơn hủy hoặc hết hạn thanh toán.
  @Column({ type: 'integer', default: 0 })
  stock!: number;

  // Số đã bán (cộng khi đơn được thanh toán); biến thể đã bán thì không xóa được, chỉ ngừng bán.
  @Column({ type: 'integer', default: 0 })
  sold!: number;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;
}
