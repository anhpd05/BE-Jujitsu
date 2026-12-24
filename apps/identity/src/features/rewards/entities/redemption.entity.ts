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
import { Reward } from './reward.entity';

// Một lượt đổi quà. Unique (user, reward): mỗi fan đổi mỗi món một lần.
@Entity('reward_redemptions')
@Index('uq_reward_redemptions_user_reward', ['userId', 'rewardId'], {
  unique: true,
})
@Index('uq_reward_redemptions_code', ['code'], { unique: true })
@Index('idx_reward_redemptions_reward_id', ['rewardId'])
export class Redemption extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', length: 35 })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_reward_redemptions_user',
  })
  user!: Relation<User>;

  @Column({ name: 'reward_id' })
  rewardId!: number;

  @ManyToOne(() => Reward, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'reward_id',
    foreignKeyConstraintName: 'fk_reward_redemptions_reward',
  })
  reward!: Relation<Reward>;

  // Mã fan đưa cho BTC để nhận quà, dạng GQ-XXXXXXXX.
  @Column({ length: 20 })
  code!: string;

  // Số Xu đã trừ lúc đổi (giá quà có thể đổi sau đó).
  @Column({ type: 'int' })
  price!: number;

  // Lúc BTC trao quà; null là chưa nhận.
  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;
}
