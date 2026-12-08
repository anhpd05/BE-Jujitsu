import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { PAYMENT_RESULTS } from './payment.entity';

// Kết quả xử lý một IPN hợp lệ: bỏ qua (không phải "đã thu tiền"), gửi trùng, mã đơn lạ, hoặc kết quả ghi khoản tiền.
export const IPN_OUTCOMES = [
  'IGNORED',
  'DUPLICATE',
  'ORDER_NOT_FOUND',
  ...PAYMENT_RESULTS,
] as const;
export type IpnOutcome = (typeof IPN_OUTCOMES)[number];

// Trạng thái dòng log: RECEIVED khi vừa nhận (chưa xử lý xong), INVALID_SECRET (đã trả 401), ERROR (lỗi hạ tầng, đã
// trả 500 để SePay gửi lại), còn lại là IpnOutcome.
export const IPN_LOG_OUTCOMES = [
  'RECEIVED',
  'INVALID_SECRET',
  'ERROR',
  ...IPN_OUTCOMES,
] as const;
export type IpnLogOutcome = (typeof IPN_LOG_OUTCOMES)[number];

// Sổ ghi mọi lần SePay (hoặc ai đó) gọi IPN, kể cả sai secret, bỏ qua, gửi trùng: để đối soát khi có sự cố. Không có
// unique: mỗi lần gọi một dòng. Bảng `payments` vẫn là sổ tiền (chặn ghi trùng). Không lưu giá trị header X-Secret-Key.
@Entity('payment_ipn_logs')
@Index('idx_payment_ipn_logs_order_code', ['orderCode'])
export class PaymentIpnLog extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  // Header X-Forwarded-For tới commerce (IP gốc do Traefik, gateway nối thêm); chỉ để tra cứu, không dùng để tin cậy.
  @Column({
    name: 'forwarded_for',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  forwardedFor!: string | null;

  @Column({ name: 'secret_valid', type: 'boolean' })
  secretValid!: boolean;

  // notification_type, order.order_invoice_number, transaction.id đọc từ body (thiếu hoặc sai kiểu thì null).
  @Column({
    name: 'notification_type',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  notificationType!: string | null;

  @Column({ name: 'order_code', type: 'varchar', length: 64, nullable: true })
  orderCode!: string | null;

  @Column({
    name: 'provider_transaction_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  providerTransactionId!: string | null;

  @Column({ type: 'enum', enum: [...IPN_LOG_OUTCOMES], default: 'RECEIVED' })
  outcome!: IpnLogOutcome;

  // Thông báo lỗi khi outcome = ERROR.
  @Column({ type: 'varchar', length: 500, nullable: true })
  error!: string | null;

  // Nguyên body SePay gửi.
  @Column({ type: 'jsonb', nullable: true })
  payload!: unknown;
}
