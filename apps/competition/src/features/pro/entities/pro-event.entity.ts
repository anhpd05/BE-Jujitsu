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
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { PRO_EVENT_STATUSES, type ProEventStatus } from '../types/pro.types';
import { ProBout } from './pro-bout.entity';
import { ProLeague } from './pro-league.entity';

// Event PRO đơn ngày thuộc một hệ thống giải; thẻ đấu là các trận pro_bouts xếp theo card_order.
@Entity('pro_events')
@Index('idx_pro_events_league_id', ['leagueId'])
export class ProEvent extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'league_id' })
  leagueId!: number;

  // RESTRICT: không xóa cứng league còn event (xóa mềm thì service tự kiểm).
  @ManyToOne(() => ProLeague, (league) => league.events, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'league_id',
    foreignKeyConstraintName: 'fk_pro_events_league',
  })
  league!: Relation<ProLeague>;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ name: 'start_at', type: 'timestamptz' })
  startAt!: Date;

  @Column({ length: NAME_MAX_LENGTH })
  venue!: string;

  // Ảnh poster (URL Cloudinary do CMS tải lên); null = chưa có.
  @Column({
    name: 'poster_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  posterUrl!: string | null;

  @Column({ type: 'enum', enum: [...PRO_EVENT_STATUSES], default: 'UPCOMING' })
  status!: ProEventStatus;

  @OneToMany(() => ProBout, (bout) => bout.event)
  bouts!: Relation<ProBout[]>;
}
