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
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { Category } from '../../categories/entities/category.entity';

// Trạng thái giải: BTC tự đổi (không tự tính theo ngày, giống mma-be); DTO dùng mảng này để kiểm giá trị client gửi.
export const EVENT_STATUSES = ['UPCOMING', 'LIVE', 'ENDED'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

// Một giải đấu. Entity là chuẩn của bảng: đổi cột ở đây rồi chạy competition:migration-generate.
// Tên giải không trùng giữa các giải chưa xóa (xóa mềm rồi thì tên dùng lại được).
@Entity('events')
@Index('uq_events_name', ['name'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class Event extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ name: 'start_time', type: 'timestamptz' })
  startTime!: Date;

  @Column({ name: 'location_name', length: NAME_MAX_LENGTH, default: '' })
  locationName!: string;

  @Column({ name: 'location_address', type: 'text', default: '' })
  locationAddress!: string;

  // Chỉ lưu đường dẫn ảnh; chưa có endpoint upload.
  @Column({
    name: 'poster_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  posterUrl!: string | null;

  @Column({ type: 'enum', enum: [...EVENT_STATUSES], default: 'UPCOMING' })
  status!: EventStatus;

  // false = giải ẩn khỏi trang công khai của fan; CMS vẫn thấy.
  @Column({ name: 'is_public', default: true })
  isPublic!: boolean;

  // Khung giờ nhận đăng ký; null = không giới hạn phía đó.
  @Column({ name: 'registration_open_at', type: 'timestamptz', nullable: true })
  registrationOpenAt!: Date | null;

  @Column({
    name: 'registration_close_at',
    type: 'timestamptz',
    nullable: true,
  })
  registrationCloseAt!: Date | null;

  // Lần BTC công bố lịch thi đấu gần nhất; null = chưa công bố.
  @Column({
    name: 'schedule_published_at',
    type: 'timestamptz',
    nullable: true,
  })
  schedulePublishedAt!: Date | null;

  @OneToMany(() => Category, (category) => category.event)
  categories!: Relation<Category[]>;
}
