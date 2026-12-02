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
import { Event } from '../../events/entities/event.entity';
import { Mat } from './mat.entity';

// Một ngày thi đấu của giải (ngày 1, ngày 2…); BTC sửa trực tiếp qua bảng xếp sàn. Mỗi ngày có các sàn riêng.
// Số ngày không trùng trong một giải (ngày chưa xóa).
@Entity('competition_days')
@Index('uq_competition_days_event_day', ['eventId', 'dayNumber'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class CompetitionDay extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải còn ngày thi đấu bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_competition_days_event',
  })
  event!: Relation<Event>;

  // Thứ tự ngày trong giải, bắt đầu từ 1.
  @Column({ name: 'day_number', type: 'smallint' })
  dayNumber!: number;

  // Cột date: TypeORM trả chuỗi 'YYYY-MM-DD', không đổi sang Date nên không lệch múi giờ.
  @Column({ type: 'date' })
  date!: string;

  @OneToMany(() => Mat, (mat) => mat.day)
  mats!: Relation<Mat[]>;
}
