import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

// Chuỗi nhận thưởng đăng nhập 7 ngày của một fan: `day` = số ngày đã nhận trong chuỗi, `last_claimed_on` = ngày VN
// nhận gần nhất. Bỏ lỡ một ngày thì chuỗi về 0 (tính lúc đọc, không cần job).
@Entity('login_streaks')
@Index('uq_login_streaks_user_id', ['userId'], { unique: true })
export class LoginStreak extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'user_id', length: 35 })
  userId!: string;

  @OneToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_login_streaks_user',
  })
  user!: Relation<User>;

  @Column({ type: 'smallint', default: 0 })
  day!: number;

  // Cột date: TypeORM trả chuỗi "YYYY-MM-DD", không lệch múi giờ.
  @Column({ name: 'last_claimed_on', type: 'date', nullable: true })
  lastClaimedOn!: string | null;
}
