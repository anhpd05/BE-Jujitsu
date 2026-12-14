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
import { Category } from '../../categories/entities/category.entity';
import { Registration } from '../../registrations/entities/registration.entity';

// Quyết định của BTC về huy chương của một VĐV: NONE không trao; WAIVED miễn trừ quy định bỏ cuộc (chỉ ghi nhận).
export const MEDAL_DECISIONS = ['NONE', 'WAIVED'] as const;
export type MedalDecision = (typeof MEDAL_DECISIONS)[number];

// Điều chỉnh huy chương BTC nhập tay cho một hồ sơ trong một hạng mục. Chỉ lưu dòng khác mặc định (được xét, không
// điểm BTC, không quyết định); lưu lại thì xóa cứng các dòng cũ của hạng mục rồi ghi mới.
@Entity('medal_adjustments')
@Index(
  'uq_medal_adjustments_category_registration',
  ['categoryId', 'registrationId'],
  { unique: true, where: '"deleted_at" IS NULL' },
)
export class MedalAdjustment extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'category_id' })
  categoryId!: number;

  // CASCADE: điều chỉnh không còn nghĩa khi hạng mục hoặc hồ sơ bị xóa cứng.
  @ManyToOne(() => Category, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'fk_medal_adjustments_category',
  })
  category!: Relation<Category>;

  @Column({ name: 'registration_id' })
  registrationId!: number;

  @ManyToOne(() => Registration, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'registration_id',
    foreignKeyConstraintName: 'fk_medal_adjustments_registration',
  })
  registration!: Relation<Registration>;

  // false: VĐV không được xét huy chương, ô huy chương của họ để trống.
  @Column({ name: 'eligible', default: true })
  eligible!: boolean;

  // Điểm BTC dùng xếp lại hạng nội dung vòng tròn (cao xếp trên); null = theo kết quả thi đấu.
  @Column({ name: 'btc_points', type: 'smallint', nullable: true })
  btcPoints!: number | null;

  @Column({
    name: 'decision',
    type: 'enum',
    enum: MEDAL_DECISIONS,
    nullable: true,
  })
  decision!: MedalDecision | null;
}
