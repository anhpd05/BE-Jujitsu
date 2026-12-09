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
  FINISH_TIME_MAX_LENGTH,
  OPEN_ID_MAX_LENGTH,
} from '../../../common/constants';
import { Category } from '../../categories/entities/category.entity';
import { Event } from '../../events/entities/event.entity';
import { Registration } from '../../registrations/entities/registration.entity';
import { Slot } from '../../schedules/entities/slot.entity';

// Giá trị cho phép của các cột enum; DTO và hàm thuần dùng chung các mảng này.
export const CORNERS = ['RED', 'BLUE'] as const;
export type Corner = (typeof CORNERS)[number];
// SCHEDULED chờ đấu, FIGHTING đang đấu (scoring đặt, từ đợt 2), FINISHED đã có kết quả, BYE đặc cách vào vòng sau.
export const MATCH_STATUSES = [
  'SCHEDULED',
  'FIGHTING',
  'FINISHED',
  'BYE',
] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];
// Trận luôn có người thắng, người thua (không hòa, không "không kết quả").
export const MATCH_RESULT_TYPES = [
  'KO',
  'TKO',
  'SUBMISSION',
  'DECISION',
  'WALKOVER',
] as const;
export type MatchResultType = (typeof MATCH_RESULT_TYPES)[number];

// Một trận của sơ đồ một hạng mục, sinh khi bốc thăm (bốc lại thì trận cũ bị xóa mềm). Loại trực tiếp (KO) lưu chiều
// xuôi: người thắng vào trận next_match_id ở góc next_corner. Vòng tròn (RR) không có trận kế.
// Trận BYE là một dòng status = 'BYE' (góc đỏ là người có mặt), không vào hàng chờ sàn.
// Hai cặp cột sàn: slot_id/queue_position là lịch đã công bố (khán giả, scoring đọc), draft_slot_id/draft_queue_position
// là bảng xếp sàn nháp của BTC.
@Entity('matches')
@Index('idx_matches_event_id', ['eventId'])
@Index('idx_matches_category_id', ['categoryId'])
@Index('idx_matches_slot_id', ['slotId'])
@Index('idx_matches_draft_slot_id', ['draftSlotId'])
@Index('idx_matches_red_registration_id', ['redRegistrationId'])
@Index('idx_matches_blue_registration_id', ['blueRegistrationId'])
// Postgres không coi hai NULL là trùng nên trận chưa đánh số không va chạm nhau.
@Index('uq_matches_event_bout', ['eventId', 'boutNumber'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
// Một vị trí trong sơ đồ chỉ có một trận sống: chặn hai lần bốc thăm chạy cùng lúc sinh hai bộ trận.
@Index(
  'uq_matches_category_round_branch',
  ['categoryId', 'roundNumber', 'branchPosition'],
  { unique: true, where: '"deleted_at" IS NULL' },
)
export class Match extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // Relation<> vì các entity import lẫn nhau. Mọi khóa ngoại RESTRICT: xóa cứng dòng còn trận trỏ tới bị chặn.
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_matches_event',
  })
  event!: Relation<Event>;

  @Column({ name: 'category_id' })
  categoryId!: number;

  @ManyToOne(() => Category, (category) => category.matches, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'fk_matches_category',
  })
  category!: Relation<Category>;

  // Vòng của trận, bắt đầu từ 1.
  @Column({ name: 'round_number', type: 'smallint' })
  roundNumber!: number;

  // Vị trí trận trong vòng, bắt đầu từ 0.
  @Column({ name: 'branch_position', type: 'smallint' })
  branchPosition!: number;

  // Hồ sơ đăng ký ở góc đỏ, góc xanh (đồng đội: hồ sơ trưởng đội); null = chờ người thắng trận trước.
  @Column({ name: 'red_registration_id', type: 'int', nullable: true })
  redRegistrationId!: number | null;

  @ManyToOne(() => Registration, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'red_registration_id',
    foreignKeyConstraintName: 'fk_matches_red_registration',
  })
  redRegistration!: Relation<Registration> | null;

  @Column({ name: 'blue_registration_id', type: 'int', nullable: true })
  blueRegistrationId!: number | null;

  @ManyToOne(() => Registration, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'blue_registration_id',
    foreignKeyConstraintName: 'fk_matches_blue_registration',
  })
  blueRegistration!: Relation<Registration> | null;

  // Trận người thắng đi tiếp (chỉ KO); null với chung kết và trận vòng tròn.
  @Column({ name: 'next_match_id', type: 'int', nullable: true })
  nextMatchId!: number | null;

  @ManyToOne(() => Match, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'next_match_id',
    foreignKeyConstraintName: 'fk_matches_next_match',
  })
  nextMatch!: Relation<Match> | null;

  // Góc người thắng vào ở trận kế.
  @Column({
    name: 'next_corner',
    type: 'enum',
    enum: [...CORNERS],
    nullable: true,
  })
  nextCorner!: Corner | null;

  @Column({ type: 'enum', enum: [...MATCH_STATUSES], default: 'SCHEDULED' })
  status!: MatchStatus;

  // Mã của lần bắt đầu trận hiện tại, do laptop ở sân tạo khi trọng tài bấm "Bắt đầu" (lệnh match.start).
  // Trống khi trận chưa bắt đầu hoặc vừa bị hủy bắt đầu.
  // Dùng để nhận ra lệnh cũ tới muộn: trận đang lưu mã B2 mà lệnh hủy mang mã A1 (của lần bắt đầu trước) thì bỏ qua.
  @Column({
    name: 'open_id',
    type: 'varchar',
    length: OPEN_ID_MAX_LENGTH,
    nullable: true,
  })
  openId!: string | null;

  // Góc thắng, null đến khi có kết quả.
  @Column({
    name: 'win_corner',
    type: 'enum',
    enum: [...CORNERS],
    nullable: true,
  })
  winCorner!: Corner | null;

  @Column({
    name: 'result_type',
    type: 'enum',
    enum: [...MATCH_RESULT_TYPES],
    nullable: true,
  })
  resultType!: MatchResultType | null;

  // Mô tả cách thắng do BTC nhập.
  @Column({ name: 'win_method_desc', type: 'text', nullable: true })
  winMethodDesc!: string | null;

  // Hiệp kết thúc trận (tính cả hiệp phụ).
  @Column({ name: 'finish_round', type: 'smallint', nullable: true })
  finishRound!: number | null;

  // Thời điểm kết thúc trong hiệp, dạng 'M:SS' hoặc 'MM:SS'.
  @Column({
    name: 'finish_time',
    type: 'varchar',
    length: FINISH_TIME_MAX_LENGTH,
    nullable: true,
  })
  finishTime!: string | null;

  // Số trận trong giải, chỉ có khi trận nằm trong lịch đã công bố.
  @Column({ name: 'bout_number', type: 'int', nullable: true })
  boutNumber!: number | null;

  // Sàn và vị trí trong hàng chờ (từ 0) của lịch đã công bố.
  @Column({ name: 'slot_id', type: 'int', nullable: true })
  slotId!: number | null;

  @ManyToOne(() => Slot, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'slot_id', foreignKeyConstraintName: 'fk_matches_slot' })
  slot!: Relation<Slot> | null;

  @Column({ name: 'queue_position', type: 'smallint', nullable: true })
  queuePosition!: number | null;

  // Sàn và vị trí trong hàng chờ của bảng xếp sàn nháp; công bố thì chép sang cặp cột trên.
  @Column({ name: 'draft_slot_id', type: 'int', nullable: true })
  draftSlotId!: number | null;

  @ManyToOne(() => Slot, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'draft_slot_id',
    foreignKeyConstraintName: 'fk_matches_draft_slot',
  })
  draftSlot!: Relation<Slot> | null;

  @Column({ name: 'draft_queue_position', type: 'smallint', nullable: true })
  draftQueuePosition!: number | null;
}
