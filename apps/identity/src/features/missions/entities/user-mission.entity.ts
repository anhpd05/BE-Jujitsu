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
import { User } from '../../users/entities/user.entity';
import {
  USER_MISSION_STATUSES,
  type UserMissionStatus,
} from '../types/missions.types';
import { Mission } from './mission.entity';

// Tiến độ một nhiệm vụ của một fan trong một kỳ (`period_key` = "2026-12-09" hoặc "2026-W50"); sang kỳ mới là dòng mới.
@Entity('user_missions')
@Index(
  'uq_user_missions_user_mission_period',
  ['userId', 'missionId', 'periodKey'],
  {
    unique: true,
    where: '"deleted_at" IS NULL',
  },
)
@Index('idx_user_missions_mission_id', ['missionId'])
export class UserMission extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', length: 35 })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_user_missions_user',
  })
  user!: Relation<User>;

  @Column({ name: 'mission_id' })
  missionId!: number;

  @ManyToOne(() => Mission, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'mission_id',
    foreignKeyConstraintName: 'fk_user_missions_mission',
  })
  mission!: Relation<Mission>;

  @Column({ name: 'period_key', length: 10 })
  periodKey!: string;

  @Column({ type: 'smallint', default: 0 })
  progress!: number;

  @Column({
    type: 'enum',
    enum: [...USER_MISSION_STATUSES],
    default: 'IN_PROGRESS',
  })
  status!: UserMissionStatus;

  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt!: Date | null;

  // `ref` đã cộng trong kỳ (id video, id VĐV...): cùng ref gửi lại không cộng thêm. Dài tối đa bằng `target`.
  @Column({ name: 'seen_refs', type: 'jsonb', default: () => "'[]'" })
  seenRefs!: string[];
}
