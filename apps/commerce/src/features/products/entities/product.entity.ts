import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  OPTION_LABEL_MAX_LENGTH,
} from '../../../common/constants';
import { ProductVariant } from './product-variant.entity';

// Nhãn nổi bật của sản phẩm trên app: bán chạy, được ưa chuộng, mới; null là không gắn nhãn.
export const PRODUCT_TAGS = ['HOT', 'POPULAR', 'NEW'] as const;
export type ProductTag = (typeof PRODUCT_TAGS)[number];

// Một dòng thông số kỹ thuật hiện ở trang chi tiết, ví dụ { label: "Chất liệu", value: "Cotton 100%" }.
export interface IProductSpec {
  label: string;
  value: string;
}

// Một dòng sản phẩm (võ phục, đai, găng…); thứ fan mua là biến thể (size, màu) của dòng này.
// Entity là chuẩn của bảng: đổi cột ở đây rồi chạy commerce:migration-generate.
@Entity('products')
export class Product extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  specs!: IProductSpec[];

  // Ảnh bìa và thư viện ảnh: chỉ lưu đường dẫn, chưa có endpoint upload.
  @Column({
    name: 'image_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  imageUrl!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  images!: string[];

  // Giá mặc định cho biến thể mới; displayPrice là giá gạch ngang hiển thị (null = không giảm giá).
  @Column({ name: 'default_price', type: 'integer' })
  defaultPrice!: number;

  @Column({ name: 'display_price', type: 'integer', nullable: true })
  displayPrice!: number | null;

  // Tên nhóm biến thể hiện trên app, ví dụ "Size" hay "Màu".
  @Column({
    name: 'option_label',
    length: OPTION_LABEL_MAX_LENGTH,
    default: 'Size',
  })
  optionLabel!: string;

  @Column({ type: 'enum', enum: [...PRODUCT_TAGS], nullable: true })
  tag!: ProductTag | null;

  // Tổng số đã bán của mọi biến thể (cộng khi đơn được thanh toán), số lượt xem trang chi tiết.
  @Column({ name: 'total_sold', type: 'integer', default: 0 })
  totalSold!: number;

  @Column({ name: 'view_count', type: 'integer', default: 0 })
  viewCount!: number;

  // false = ngừng bán: fan không thấy, đơn cũ vẫn giữ.
  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  @OneToMany(() => ProductVariant, (variant) => variant.product)
  variants!: Relation<ProductVariant[]>;
}
