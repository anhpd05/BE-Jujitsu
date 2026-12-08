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
import { ProductVariant } from '../../products/entities/product-variant.entity';

// Một món trong giỏ hàng của fan: biến thể + số lượng. Giỏ lưu trên server nên đổi máy vẫn còn.
// userId là id fan trong JWT của identity (khác DB nên không có khóa ngoại). Bỏ món hoặc đặt hàng xong thì xóa mềm,
// nên unique (fan, biến thể) chỉ tính món chưa xóa.
@Entity('cart_items')
@Index('uq_cart_items_user_variant', ['userId', 'variantId'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class CartItem extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', length: 64 })
  userId!: string;

  @Column({ name: 'variant_id' })
  variantId!: number;

  // CASCADE: biến thể bị xóa cứng thì món trong giỏ đi theo. Biến thể đã xóa mềm thì khi nạp kèm sẽ là null.
  @ManyToOne(() => ProductVariant, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'variant_id',
    foreignKeyConstraintName: 'fk_cart_items_variant',
  })
  variant!: Relation<ProductVariant> | null;

  @Column({ type: 'integer' })
  quantity!: number;
}
