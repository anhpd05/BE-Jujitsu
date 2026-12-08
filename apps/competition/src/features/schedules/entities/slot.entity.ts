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
import { SLOT_NAME_MAX_LENGTH } from '../../../common/constants';
import { Event } from '../../events/entities/event.entity';

// Một sàn đấu (slot) trong một ngày thi đấu của giải. Ngày không có bảng riêng: mỗi sàn mang số ngày và ngày lịch
// của nó, các sàn cùng day_number phải cùng date (service kiểm khi lưu). Hàng chờ của sàn là các trận trỏ về sàn
// (matches.slot_id đã công bố, matches.draft_slot_id nháp). Giờ dự kiến của trận tính từ giờ bắt đầu, phút mỗi trận,
// phút nghỉ và độ trễ của sàn.
@Entity('slots')
@Index('idx_slots_event_id', ['eventId'])
export class Slot extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải còn sàn bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'event_id', foreignKeyConstraintName: 'fk_slots_event' })
  event!: Relation<Event>;

  // Ngày thứ mấy của giải, bắt đầu từ 1.
  @Column({ name: 'day_number', type: 'smallint' })
  dayNumber!: number;

  // Ngày lịch của sàn. Cột date: TypeORM trả chuỗi 'YYYY-MM-DD', không đổi sang Date nên không lệch múi giờ.
  @Column({ type: 'date' })
  date!: string;

  @Column({ length: SLOT_NAME_MAX_LENGTH })
  name!: string;

  // Giờ bắt đầu sàn: lưu 'HH:MM:00', đọc ra chuỗi 'HH:MM:SS' (response cắt còn 'HH:MM').
  @Column({ name: 'start_time', type: 'time' })
  startTime!: string;

  // Phút dự kiến mỗi trận.
  @Column({ name: 'match_minutes', type: 'smallint' })
  matchMinutes!: number;

  // Phút nghỉ giữa hai trận liên tiếp trên sàn.
  @Column({ name: 'rest_minutes', type: 'smallint' })
  restMinutes!: number;

  // Phút trễ cộng thêm vào giờ bắt đầu khi sàn chạy chậm.
  @Column({ name: 'delay_minutes', type: 'smallint', default: 0 })
  delayMinutes!: number;

  // Số trận tối đa của sàn; null = không giới hạn.
  @Column({ name: 'max_matches', type: 'smallint', nullable: true })
  maxMatches!: number | null;

  // Thứ tự sàn khi hiển thị và khi đánh số trận xen kẽ: nhỏ đứng trước.
  @Column({ name: 'display_order', type: 'smallint', default: 0 })
  displayOrder!: number;
}
