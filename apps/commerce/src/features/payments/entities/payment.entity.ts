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
import { ShopOrder } from '../../orders/entities/shop-order.entity';
import { TicketOrder } from '../../tickets/entities/ticket-order.entity';

// Cổng thanh toán đã dùng; hiện chỉ có SePay.
export const PAYMENT_PROVIDERS = ['SEPAY'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

// Kết quả ghi nhận một khoản tiền: khớp đơn (đơn sang PAID), về khi đơn đã hủy (phải hoàn), lệch số tiền (không nhận).
export const PAYMENT_RESULTS = [
  'APPLIED',
  'LATE_REFUND_REQUIRED',
  'AMOUNT_MISMATCH',
] as const;
export type PaymentResult = (typeof PAYMENT_RESULTS)[number];

// Một khoản tiền SePay báo về qua IPN (hoặc job đối soát tìm thấy). providerTransactionId unique: IPN gửi lại cùng
// giao dịch thì insert trùng → bỏ qua, không ghi nhận tiền hai lần.
@Entity('payments')
@Index(
  'uq_payments_provider_transaction',
  ['provider', 'providerTransactionId'],
  {
    unique: true,
  },
)
@Index('idx_payments_order_id', ['orderId'])
@Index('idx_payments_ticket_order_id', ['ticketOrderId'])
export class Payment extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  // Khoản tiền thuộc đúng một đơn: đơn hàng (order_id) hoặc đơn vé (ticket_order_id), cột còn lại null.
  @Column({ name: 'order_id', type: 'integer', nullable: true })
  orderId!: number | null;

  @ManyToOne(() => ShopOrder, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_payments_order',
  })
  order!: Relation<ShopOrder> | null;

  @Column({ name: 'ticket_order_id', type: 'integer', nullable: true })
  ticketOrderId!: number | null;

  @ManyToOne(() => TicketOrder, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'ticket_order_id',
    foreignKeyConstraintName: 'fk_payments_ticket_order',
  })
  ticketOrder!: Relation<TicketOrder> | null;

  @Column({ type: 'enum', enum: [...PAYMENT_PROVIDERS], default: 'SEPAY' })
  provider!: PaymentProvider;

  // transaction.id của SePay (UUID).
  @Column({ name: 'provider_transaction_id', length: 64 })
  providerTransactionId!: string;

  // BANK_TRANSFER, CARD, NAPAS_BANK_TRANSFER… theo SePay.
  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  paymentMethod!: string | null;

  @Column({ type: 'integer' })
  amount!: number;

  @Column({ type: 'enum', enum: [...PAYMENT_RESULTS] })
  result!: PaymentResult;

  // Nguyên payload SePay gửi, để đối soát khi có tranh chấp.
  @Column({ name: 'raw_payload', type: 'jsonb' })
  rawPayload!: Record<string, unknown>;
}
