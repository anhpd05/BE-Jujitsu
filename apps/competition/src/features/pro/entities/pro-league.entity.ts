import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  NAME_MAX_LENGTH,
  PRO_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { LEAGUE_KINDS, type LeagueKind } from '../types/pro.types';
import { ProEvent } from './pro-event.entity';

// Một hệ thống giải (league) của CMS: gom các event PRO cùng thương hiệu, mùa giải.
@Entity('pro_leagues')
export class ProLeague extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ type: 'enum', enum: [...LEAGUE_KINDS] })
  kind!: LeagueKind;

  @Column({ length: PRO_SHORT_TEXT_MAX_LENGTH })
  season!: string;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  // Số event đã tổ chức trước khi có hệ thống; số event hiển thị = cột này + event PRO đang có.
  @Column({ name: 'archived_events', type: 'int', default: 0 })
  archivedEvents!: number;

  @OneToMany(() => ProEvent, (event) => event.league)
  events!: Relation<ProEvent[]>;
}
