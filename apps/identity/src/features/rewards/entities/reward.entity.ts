import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Một món quà fan đổi bằng Xu. Quà mẫu nạp bằng identity:seed-rewards.
@Entity('rewards')
@Index('uq_rewards_code', ['code'], { unique: true })
export class Reward extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  // Mã cố định để seed chạy lại không tạo trùng.
  @Column({ length: 50 })
  code!: string;

  @Column({ length: 100 })
  name!: string;

  @Column({ name: 'image_url', length: 500 })
  imageUrl!: string;

  // Số Xu để đổi một món.
  @Column({ type: 'int' })
  price!: number;

  // Số lượng còn lại, giảm 1 mỗi lượt đổi.
  @Column({ type: 'int' })
  stock!: number;

  // Hạn chót để đổi; quà đã đổi rồi thì không hết hạn.
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'display_order', type: 'smallint', default: 0 })
  displayOrder!: number;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;
}
