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
import { MAT_NAME_MAX_LENGTH } from '../../../common/constants';
import { Event } from '../../events/entities/event.entity';
import { CompetitionDay } from './competition-day.entity';

// Một sàn đấu trong một ngày thi đấu. Hàng chờ của sàn là các trận trỏ về sàn (matches.mat_id đã công bố,
// matches.draft_mat_id nháp). Giờ dự kiến của trận tính từ giờ bắt đầu, phút mỗi trận, phút nghỉ và độ trễ của sàn.
@Entity('mats')
@Index('idx_mats_event_id', ['eventId'])
@Index('idx_mats_day_id', ['dayId'])
export class Mat extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải, ngày còn sàn bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'event_id', foreignKeyConstraintName: 'fk_mats_event' })
  event!: Relation<Event>;

  @Column({ name: 'day_id' })
  dayId!: number;

  @ManyToOne(() => CompetitionDay, (day) => day.mats, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'day_id', foreignKeyConstraintName: 'fk_mats_day' })
  day!: Relation<CompetitionDay>;

  @Column({ length: MAT_NAME_MAX_LENGTH })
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
