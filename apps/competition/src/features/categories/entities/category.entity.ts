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
  CODE_MAX_LENGTH,
  NAME_MAX_LENGTH,
  WEIGHT_CLASS_MAX_LENGTH,
} from '../../../common/constants';
import { Discipline } from '../../disciplines/entities/discipline.entity';
import { Event } from '../../events/entities/event.entity';
import { Match } from '../../matches/entities/match.entity';
import { Registration } from '../../registrations/entities/registration.entity';

// Giá trị cho phép của các cột enum; DTO dùng chung các mảng này để kiểm giá trị client gửi.
export const CATEGORY_GENDERS = ['M', 'F'] as const;
export type CategoryGender = (typeof CATEGORY_GENDERS)[number];
export const CATEGORY_TYPES = ['INDIVIDUAL', 'TEAM'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];
export const BRACKET_TYPES = ['SINGLE_ELIMINATION', 'ROUND_ROBIN'] as const;
export type BracketType = (typeof BRACKET_TYPES)[number];

// Trạng thái sơ đồ: NONE chưa bốc, DRAFT đã bốc chưa công bố, PUBLISHED đã công bố (trận mới được xếp sàn).
export const BRACKET_STATES = ['NONE', 'DRAFT', 'PUBLISHED'] as const;
export type BracketState = (typeof BRACKET_STATES)[number];

// Hạng mục (nội dung thi đấu) của một giải = loại hình × giới tính × hạng cân × lứa tuổi.
// Entity là chuẩn của bảng: đổi cột ở đây rồi chạy competition:migration-generate. Tên hạng mục không trùng trong
// cùng một giải (hạng mục chưa xóa).
@Entity('categories')
@Index('uq_categories_event_name', ['eventId', 'name'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_categories_discipline_id', ['disciplineId'])
export class Category extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. RESTRICT: xóa cứng giải còn hạng mục bị chặn (xóa mềm thì EventsService
  // tự kiểm trước).
  @ManyToOne(() => Event, (event) => event.categories, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_categories_event',
  })
  event!: Relation<Event>;

  @Column({ name: 'discipline_id' })
  disciplineId!: number;

  @ManyToOne(() => Discipline, (discipline) => discipline.categories, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'discipline_id',
    foreignKeyConstraintName: 'fk_categories_discipline',
  })
  discipline!: Relation<Discipline>;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  // Mã ngắn của hạng mục, vd. 'FSM62'; do CMS sinh, BE chỉ lưu.
  @Column({ length: CODE_MAX_LENGTH, default: '' })
  code!: string;

  // Hạng cân dạng chữ ("60", "+94"): giữ nguyên chữ "+" nên không đổi sang số được. null = không chia cân (vd. Duo).
  @Column({
    name: 'weight_class',
    type: 'varchar',
    length: WEIGHT_CLASS_MAX_LENGTH,
    nullable: true,
  })
  weightClass!: string | null;

  // null = hỗn hợp, không giới hạn giới tính.
  @Column({ type: 'enum', enum: [...CATEGORY_GENDERS], nullable: true })
  gender!: CategoryGender | null;

  // Tuổi thi đấu tối thiểu, tối đa; null = không giới hạn phía đó.
  @Column({ name: 'age_min', type: 'smallint', nullable: true })
  ageMin!: number | null;

  @Column({ name: 'age_max', type: 'smallint', nullable: true })
  ageMax!: number | null;

  @Column({ type: 'enum', enum: [...CATEGORY_TYPES], default: 'INDIVIDUAL' })
  type!: CategoryType;

  @Column({
    name: 'bracket_type',
    type: 'enum',
    enum: [...BRACKET_TYPES],
    default: 'SINGLE_ELIMINATION',
  })
  bracketType!: BracketType;

  // Chưa ép khi đăng ký (giống mma-be: chỉ lưu).
  @Column({ name: 'max_participants', type: 'int', nullable: true })
  maxParticipants!: number | null;

  // Khóa danh sách: ngừng nhận đăng ký, bắt buộc trước khi bốc thăm sơ đồ.
  @Column({ name: 'is_locked', default: false })
  isLocked!: boolean;

  // Đã có sơ đồ (DRAFT, PUBLISHED) thì không mở khóa danh sách, không đổi loại hạng mục hay kiểu sơ đồ.
  @Column({
    name: 'bracket_state',
    type: 'enum',
    enum: [...BRACKET_STATES],
    default: 'NONE',
  })
  bracketState!: BracketState;

  // Hồ sơ đăng ký vào hạng mục; CategoriesService đếm số đăng ký qua quan hệ này.
  @OneToMany(() => Registration, (registration) => registration.category)
  registrations!: Relation<Registration[]>;

  // Trận của sơ đồ; CategoriesService đếm trạng thái trận (tiến độ hạng mục) qua quan hệ này.
  @OneToMany(() => Match, (match) => match.category)
  matches!: Relation<Match[]>;
}
