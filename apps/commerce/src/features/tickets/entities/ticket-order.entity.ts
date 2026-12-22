import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { NOTE_MAX_LENGTH, ORDER_CODE_LENGTH } from '../../../common/constants';
import {
  ORDER_CANCELLERS,
  type OrderCanceller,
} from '../../orders/entities/shop-order.entity';
import { TicketZone } from './ticket-zone.entity';
import { Ticket } from './ticket.entity';

// Trạng thái đơn vé: tập con của đơn hàng (vé không có bước duyệt, giao).
export const TICKET_ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type TicketOrderStatus = (typeof TICKET_ORDER_STATUSES)[number];

// Một lần mua vé của fan, trong một khu. code (VE…) gửi SePay làm order_invoice_number.
@Entity('ticket_orders')
@Index('uq_ticket_orders_code', ['code'], { unique: true })
@Index('uq_ticket_orders_user_idempotency_key', ['userId', 'idempotencyKey'], {
  unique: true,
})
// Mỗi fan chỉ giữ chỗ cho một đơn chờ thanh toán: không ai giữ hết khán đài bằng nhiều đơn chưa trả tiền.
@Index('uq_ticket_orders_user_pending', ['userId'], {
  unique: true,
  where: `"status" = 'PENDING_PAYMENT'`,
})
@Index('idx_ticket_orders_status_expires_at', ['status', 'expiresAt'])
export class TicketOrder extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: ORDER_CODE_LENGTH })
  code!: string;

  // Id fan trong JWT của identity (khác DB nên không có khóa ngoại).
  @Column({ name: 'user_id', length: 64 })
  userId!: string;

  @Column({ name: 'zone_id' })
  zoneId!: number;

  @ManyToOne(() => TicketZone, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'zone_id',
    foreignKeyConstraintName: 'fk_ticket_orders_zone',
  })
  zone!: Relation<TicketZone>;

  @Column({
    type: 'enum',
    enum: [...TICKET_ORDER_STATUSES],
    default: 'PENDING_PAYMENT',
  })
  status!: TicketOrderStatus;

  @Column({ type: 'integer' })
  quantity!: number;

  // Giá một vé và phí dịch vụ cả đơn chụp lúc đặt (VND); total là số SePay phải báo về đúng bằng.
  @Column({ name: 'unit_price', type: 'integer' })
  unitPrice!: number;

  @Column({ name: 'service_fee', type: 'integer' })
  serviceFee!: number;

  @Column({ type: 'integer' })
  total!: number;

  // Cùng fan + cùng khóa thì trả lại đơn cũ (bấm hai lần, app gửi lại).
  @Column({ name: 'idempotency_key', type: 'varchar', length: 64 })
  idempotencyKey!: string;

  // Hết giờ thanh toán: job hết hạn hủy đơn và nhả chỗ.
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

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

  @Column({ name: 'refunded_at', type: 'timestamptz', nullable: true })
  refundedAt!: Date | null;

  // Mã giao dịch chuyển khoản hoàn tiền admin ghi lại.
  @Column({
    name: 'refund_note',
    type: 'varchar',
    length: NOTE_MAX_LENGTH,
    nullable: true,
  })
  refundNote!: string | null;

  @OneToMany(() => Ticket, (ticket) => ticket.order)
  tickets!: Relation<Ticket[]>;
}
