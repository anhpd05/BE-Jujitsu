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
import { Event } from '../../events/entities/event.entity';
import { Registration } from '../../registrations/entities/registration.entity';

// Kết quả cân: PASS đạt, FAIL rớt cân; null = chưa có phán quyết (mới nhập số cân hoặc giờ cân).
export const WEIGH_STATUSES = ['PASS', 'FAIL'] as const;
export type WeighStatus = (typeof WEIGH_STATUSES)[number];

// Một lần cân của một hồ sơ (VĐV, hoặc trưởng đội) trong một ngày thi đấu của giải. VĐV đánh nhiều trận trong ngày
// chỉ cân một lần nên khóa là (giải, hồ sơ, ngày). committed_at có giá trị = BTC đã chốt cân: dòng bất biến, kết quả
// WO đã ghi vào trận.
@Entity('weigh_ins')
@Index('idx_weigh_ins_event_day', ['eventId', 'dayNumber'])
@Index(
  'uq_weigh_ins_event_registration_day',
  ['eventId', 'registrationId', 'dayNumber'],
  { unique: true, where: '"deleted_at" IS NULL' },
)
export class WeighIn extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải hoặc hồ sơ còn dòng cân bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_weigh_ins_event',
  })
  event!: Relation<Event>;

  @Column({ name: 'registration_id' })
  registrationId!: number;

  @ManyToOne(() => Registration, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'registration_id',
    foreignKeyConstraintName: 'fk_weigh_ins_registration',
  })
  registration!: Relation<Registration>;

  // Ngày thứ mấy của giải (slots.day_number), bắt đầu từ 1.
  @Column({ name: 'day_number', type: 'smallint' })
  dayNumber!: number;

  // Giờ cân 'HH:MM' để in phiếu, không ảnh hưởng kết quả.
  @Column({ name: 'weigh_time', type: 'varchar', length: 5, nullable: true })
  weighTime!: string | null;

  // Số cân thực (kg, 2 số thập phân). Postgres trả numeric dạng chuỗi nên đổi sang số khi đọc.
  @Column({
    name: 'weight_kg',
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value === null ? null : Number(value)),
    },
  })
  weightKg!: number | null;

  @Column({ type: 'enum', enum: [...WEIGH_STATUSES], nullable: true })
  status!: WeighStatus | null;

  // Lúc BTC chốt cân; null = còn sửa được.
  @Column({ name: 'committed_at', type: 'timestamptz', nullable: true })
  committedAt!: Date | null;
}
