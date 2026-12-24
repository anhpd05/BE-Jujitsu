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
import { COIN_REASONS, type CoinReason } from '../types/missions.types';

// Sổ Xu: mỗi lần cộng hoặc trừ là một dòng (đổi quà thì `amount` âm), số dư = tổng `amount`. Unique (user, reason, ref)
// chặn nhận thưởng hay trừ Xu hai lần dù hai request chạy cùng lúc.
@Entity('coin_transactions')
@Index('uq_coin_transactions_user_reason_ref', ['userId', 'reason', 'ref'], {
  unique: true,
})
export class CoinTransaction extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', length: 35 })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_coin_transactions_user',
  })
  user!: Relation<User>;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ type: 'enum', enum: [...COIN_REASONS] })
  reason!: CoinReason;

  // MISSION: "<code>:<period_key>"; STREAK: ngày nhận "YYYY-MM-DD"; REWARD: id món quà.
  @Column({ length: 80 })
  ref!: string;
}
