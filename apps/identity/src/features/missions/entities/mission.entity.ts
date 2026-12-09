import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import {
  MISSION_ACTIONS,
  MISSION_PERIODS,
  MISSION_TRACKINGS,
  type MissionAction,
  type MissionPeriod,
  type MissionTracking,
} from '../types/missions.types';

// Một nhiệm vụ do BTC cấu hình ở CMS; app gọi theo `code`. Số Xu thưởng chỉ lấy từ đây, không nhận từ client.
@Entity('missions')
@Index('uq_missions_code', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class Mission extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: 50 })
  code!: string;

  @Column({ length: 100 })
  title!: string;

  // Tên icon của app (vd. "play-circle"); app tự map sang hình.
  @Column({ length: 50 })
  icon!: string;

  @Column({ type: 'int' })
  reward!: number;

  // Số lần phải làm trong kỳ để được nhận thưởng.
  @Column({ type: 'smallint' })
  target!: number;

  @Column({ type: 'enum', enum: [...MISSION_PERIODS] })
  period!: MissionPeriod;

  @Column({ type: 'enum', enum: [...MISSION_ACTIONS] })
  action!: MissionAction;

  @Column({ type: 'enum', enum: [...MISSION_TRACKINGS] })
  tracking!: MissionTracking;

  @Column({ name: 'display_order', type: 'smallint', default: 0 })
  displayOrder!: number;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;
}
