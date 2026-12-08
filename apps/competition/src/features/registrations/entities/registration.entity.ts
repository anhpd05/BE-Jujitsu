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
import {
  ADMIN_ID_MAX_LENGTH,
  REMOVED_REASON_MAX_LENGTH,
} from '../../../common/constants';
import { Athlete } from '../../athletes/entities/athlete.entity';
import { Category } from '../../categories/entities/category.entity';
import { Event } from '../../events/entities/event.entity';
import type { IAthleteSnapshot } from '../types/registrations.types';

// Trạng thái hồ sơ: BTC duyệt PENDING → CONFIRMED, loại thì DISQUALIFIED. Chỉ hồ sơ CONFIRMED được bốc thăm.
export const REGISTRATION_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'DISQUALIFIED',
] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

// Cách hồ sơ bị xóa mềm: REMOVED = BTC gỡ (vẫn hiện trong danh sách "đã gỡ" của CLB), CANCELLED = hủy hồ sơ chờ duyệt
// (không hiện nữa).
export const REMOVAL_TYPES = ['REMOVED', 'CANCELLED'] as const;
export type RemovalType = (typeof REMOVAL_TYPES)[number];

// Hồ sơ đăng ký một VĐV vào một hạng mục của giải; BTC nhập thay CLB. Hạng mục đồng đội: một hồ sơ trưởng đội
// (is_lead = true) và các hồ sơ thành viên (is_lead = false, parent_id trỏ về trưởng đội).
// Một VĐV đăng ký nhiều hạng mục, nhiều giải được; chỉ chặn trùng đúng một hạng mục (hồ sơ chưa xóa).
// CLB của hồ sơ đọc từ athletes.club_id: VĐV không đổi CLB sau khi tạo nên không cần chụp lại.
@Entity('registrations')
@Index('uq_registrations_category_athlete', ['categoryId', 'athleteId'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_registrations_event_id', ['eventId'])
@Index('idx_registrations_parent_id', ['parentId'])
@Index('idx_registrations_athlete_id', ['athleteId'])
export class Registration extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  // Lấy từ hạng mục lúc tạo, lưu thêm để lọc hồ sơ theo giải.
  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải, hạng mục, VĐV còn hồ sơ bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_registrations_event',
  })
  event!: Relation<Event>;

  @Column({ name: 'category_id' })
  categoryId!: number;

  @ManyToOne(() => Category, (category) => category.registrations, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'fk_registrations_category',
  })
  category!: Relation<Category>;

  @Column({ name: 'athlete_id' })
  athleteId!: number;

  @ManyToOne(() => Athlete, (athlete) => athlete.registrations, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'athlete_id',
    foreignKeyConstraintName: 'fk_registrations_athlete',
  })
  athlete!: Relation<Athlete>;

  @Column({
    type: 'enum',
    enum: [...REGISTRATION_STATUSES],
    default: 'PENDING',
  })
  status!: RegistrationStatus;

  // null = hồ sơ cá nhân; true = trưởng đội; false = thành viên đội.
  @Column({ name: 'is_lead', type: 'boolean', nullable: true })
  isLead!: boolean | null;

  // Thành viên đội trỏ về hồ sơ trưởng đội; null với hồ sơ cá nhân và trưởng đội.
  @Column({ name: 'parent_id', type: 'int', nullable: true })
  parentId!: number | null;

  @ManyToOne(() => Registration, (registration) => registration.members, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'parent_id',
    foreignKeyConstraintName: 'fk_registrations_parent',
  })
  parent!: Relation<Registration> | null;

  @OneToMany(() => Registration, (registration) => registration.parent)
  members!: Relation<Registration[]>;

  // Bản chụp hồ sơ VĐV của giải, chụp đủ lúc duyệt lần đầu (BTC sửa được sau đó); null = chưa duyệt, dùng hồ sơ gốc.
  @Column({ type: 'jsonb', nullable: true })
  snapshot!: IAthleteSnapshot | null;

  // Ba cột dưới chỉ có giá trị khi hồ sơ đã bị xóa mềm.
  @Column({
    name: 'removal_type',
    type: 'enum',
    enum: [...REMOVAL_TYPES],
    nullable: true,
  })
  removalType!: RemovalType | null;

  // Lý do BTC gỡ, có thể rỗng.
  @Column({
    name: 'removed_reason',
    type: 'varchar',
    length: REMOVED_REASON_MAX_LENGTH,
    nullable: true,
  })
  removedReason!: string | null;

  // Id admin (IAuthUser.id) đã gỡ hoặc hủy hồ sơ; không trả ra response.
  @Column({
    name: 'removed_by',
    type: 'varchar',
    length: ADMIN_ID_MAX_LENGTH,
    nullable: true,
  })
  removedBy!: string | null;
}
