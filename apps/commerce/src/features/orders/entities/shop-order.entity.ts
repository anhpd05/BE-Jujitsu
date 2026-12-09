import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { NOTE_MAX_LENGTH, ORDER_CODE_LENGTH } from '../../../common/constants';
import { ShopOrderItem } from './shop-order-item.entity';

// Trạng thái đơn cửa hàng. Tiền chỉ đổi trạng thái qua IPN của SePay; các bước giao hàng do admin bấm trên CMS.
// PENDING_PAYMENT → PAID → APPROVED → SHIPPING → DELIVERED → COMPLETED; hủy trước khi trả → CANCELLED;
// hủy sau khi trả (hoặc tiền về khi đơn đã hủy) → REFUND_PENDING → REFUNDED (admin chuyển khoản trả rồi xác nhận).
export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'APPROVED',
  'SHIPPING',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

// Ai hủy đơn: fan, admin, hay hệ thống (hết giờ thanh toán).
export const ORDER_CANCELLERS = ['USER', 'ADMIN', 'SYSTEM'] as const;
export type OrderCanceller = (typeof ORDER_CANCELLERS)[number];

// Thông tin giao hàng fan nhập khi đặt; lưu nguyên khối vì không truy vấn theo từng trường.
export interface IDeliveryInfo {
  fullName: string;
  phone: string;
  address: string;
  note: string;
}

// Một đơn hàng của fan. code là mã hiện cho fan và gửi SePay làm order_invoice_number.
// Entity là chuẩn của bảng: đổi cột ở đây rồi chạy commerce:migration-generate.
@Entity('shop_orders')
@Index('uq_shop_orders_code', ['code'], { unique: true })
@Index('uq_shop_orders_user_idempotency_key', ['userId', 'idempotencyKey'], {
  unique: true,
})
@Index('idx_shop_orders_status_expires_at', ['status', 'expiresAt'])
export class ShopOrder extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: ORDER_CODE_LENGTH })
  code!: string;

  // Id fan trong JWT của identity (khác DB nên không có khóa ngoại).
  @Column({ name: 'user_id', length: 64 })
  userId!: string;

  @Column({
    type: 'enum',
    enum: [...ORDER_STATUSES],
    default: 'PENDING_PAYMENT',
  })
  status!: OrderStatus;

  // Tiền hàng, phí giao, tổng phải trả (VND); total là số SePay phải báo về đúng bằng.
  @Column({ name: 'items_total', type: 'integer' })
  itemsTotal!: number;

  @Column({ name: 'shipping_fee', type: 'integer' })
  shippingFee!: number;

  @Column({ type: 'integer' })
  total!: number;

  @Column({ name: 'delivery_info', type: 'jsonb' })
  deliveryInfo!: IDeliveryInfo;

  // Khóa chống đặt trùng do fan bấm hai lần / app gửi lại: cùng fan + cùng khóa thì trả lại đơn cũ.
  @Column({ name: 'idempotency_key', type: 'varchar', length: 64 })
  idempotencyKey!: string;

  // Hết giờ thanh toán: job hết hạn hủy đơn PENDING_PAYMENT quá mốc này và trả hàng về kho.
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ name: 'shipped_at', type: 'timestamptz', nullable: true })
  shippedAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancelled_by',
    type: 'enum',
    enum: [...ORDER_CANCELLERS],
    nullable: true,
  })
  cancelledBy!: OrderCanceller | null;

  @Column({
    name: 'cancel_reason',
    type: 'varchar',
    length: NOTE_MAX_LENGTH,
    nullable: true,
  })
  cancelReason!: string | null;

  // Mã vận đơn / ghi chú khi admin chuyển sang SHIPPING.
  @Column({
    name: 'shipping_note',
    type: 'varchar',
    length: NOTE_MAX_LENGTH,
    nullable: true,
  })
  shippingNote!: string | null;

  @Column({ name: 'refunded_at', type: 'timestamptz', nullable: true })
  refundedAt!: Date | null;

  // Mã giao dịch chuyển khoản hoàn tiền admin ghi lại khi xác nhận đã hoàn.
  @Column({
    name: 'refund_note',
    type: 'varchar',
    length: NOTE_MAX_LENGTH,
    nullable: true,
  })
  refundNote!: string | null;

  @OneToMany(() => ShopOrderItem, (item) => item.order)
  items!: Relation<ShopOrderItem[]>;
}
