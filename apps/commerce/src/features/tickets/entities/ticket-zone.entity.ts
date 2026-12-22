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
  TICKET_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { TicketSession } from './ticket-session.entity';

// Bốn khu của sơ đồ khán đài trên app; mỗi buổi có tối đa một khu mỗi loại.
export const TICKET_ZONE_CODES = ['VIP', 'A', 'B', 'C'] as const;
export type TicketZoneCode = (typeof TICKET_ZONE_CODES)[number];

// Một khu khán đài của một buổi. available giảm ngay khi fan giữ chỗ, tăng lại khi đơn hủy. Mọi thao tác giữ và trả chỗ
// đều UPDATE dòng này trước, nên hai đơn cùng khu luôn chạy lần lượt.
@Entity('ticket_zones')
@Index('uq_ticket_zones_session_code', ['sessionId', 'code'], { unique: true })
export class TicketZone extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'session_id' })
  sessionId!: number;

  @ManyToOne(() => TicketSession, (session) => session.zones, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'fk_ticket_zones_session',
  })
  session!: Relation<TicketSession>;

  @Column({ type: 'enum', enum: [...TICKET_ZONE_CODES] })
  code!: TicketZoneCode;

  @Column({ length: TICKET_SHORT_TEXT_MAX_LENGTH })
  name!: string;

  @Column({ length: NAME_MAX_LENGTH, default: '' })
  note!: string;

  @Column({ type: 'integer' })
  price!: number;

  // Số hàng ghế có đánh số; 0 là khu ghế tự do.
  @Column({ name: 'seat_rows', type: 'integer', default: 0 })
  seatRows!: number;

  @Column({ type: 'integer' })
  capacity!: number;

  @Column({ type: 'integer' })
  available!: number;
}
