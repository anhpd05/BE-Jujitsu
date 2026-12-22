import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  NAME_MAX_LENGTH,
  TICKET_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { TicketZone } from './ticket-zone.entity';

// Một buổi thi đấu có bán vé. Tên giải là chữ, không nối sang competition (khác DB).
@Entity('ticket_sessions')
@Index('idx_ticket_sessions_starts_at', ['startsAt'])
export class TicketSession extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_name', length: NAME_MAX_LENGTH })
  eventName!: string;

  // Tên buổi, ví dụ "Chung kết Newaza NoGi", và tên ngắn hiện ở chỗ hẹp.
  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ name: 'short_name', length: TICKET_SHORT_TEXT_MAX_LENGTH })
  shortName!: string;

  @Column({ length: NAME_MAX_LENGTH })
  venue!: string;

  @Column({ length: TICKET_SHORT_TEXT_MAX_LENGTH })
  gate!: string;

  @Column({ name: 'doors_open_at', type: 'timestamptz' })
  doorsOpenAt!: Date;

  // Tới giờ này thì ngừng bán.
  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt!: Date;

  // Admin tắt để ngừng bán sớm; vé đã bán vẫn dùng được.
  @Column({ name: 'is_on_sale', default: true })
  isOnSale!: boolean;

  @OneToMany(() => TicketZone, (zone) => zone.session)
  zones!: Relation<TicketZone[]>;
}
