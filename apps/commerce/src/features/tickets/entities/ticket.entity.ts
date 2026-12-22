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
import { TICKET_CODE_LENGTH } from '../../../common/constants';
import { TicketOrder } from './ticket-order.entity';
import { TicketZone } from './ticket-zone.entity';

// Một chỗ trong một đơn vé, tạo ngay lúc giữ chỗ. Chỉ vào cửa được khi đơn PAID. Đơn hủy thì xóa mềm để nhả ghế.
@Entity('tickets')
@Index('uq_tickets_code', ['code'], { unique: true })
// Chốt chặn cuối: một ghế chỉ có một vé còn hiệu lực. Ghế tự do có seat null nên không bị ràng buộc.
@Index('uq_tickets_zone_seat', ['zoneId', 'seat'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_tickets_order_id', ['orderId'])
export class Ticket extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'order_id' })
  orderId!: number;

  @ManyToOne(() => TicketOrder, (order) => order.tickets, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_tickets_order',
  })
  order!: Relation<TicketOrder>;

  @Column({ name: 'zone_id' })
  zoneId!: number;

  @ManyToOne(() => TicketZone, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'zone_id', foreignKeyConstraintName: 'fk_tickets_zone' })
  zone!: Relation<TicketZone>;

  // Mã ghế như A1, B8; null là ghế tự do.
  @Column({ type: 'varchar', length: 4, nullable: true })
  seat!: string | null;

  // Mã trong QR. API chỉ trả khi đơn đã PAID.
  @Column({ length: TICKET_CODE_LENGTH })
  code!: string;

  // Giờ vào cửa; đã có thì mã không dùng lại được.
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt!: Date | null;
}
