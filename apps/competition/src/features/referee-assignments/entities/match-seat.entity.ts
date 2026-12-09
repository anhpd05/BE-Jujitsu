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
import { EventReferee } from '../../event-referees/entities/event-referee.entity';
import { Match } from '../../matches/entities/match.entity';
import {
  SEAT_ROLES,
  SEAT_SOURCES,
  type SeatRole,
  type SeatSource,
} from '../types/referee-assignments.types';

// Một ghế chấm của một trận: J1/J2/J3 (giám định) hoặc REF (trọng tài đài). Mỗi ô của một trận có tối đa một dòng;
// người ngồi null = ghế để trống.
@Entity('match_seats')
@Index('uq_match_seats_match_role', ['matchId', 'role'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_match_seats_event_referee_id', ['eventRefereeId'])
export class MatchSeat extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'match_id' })
  matchId!: number;

  // RESTRICT: không xóa cứng trận còn ghế (xóa mềm thì giữ nguyên khóa).
  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'match_id',
    foreignKeyConstraintName: 'fk_match_seats_match',
  })
  match!: Relation<Match>;

  @Column({ type: 'enum', enum: [...SEAT_ROLES] })
  role!: SeatRole;

  @Column({ name: 'event_referee_id', type: 'int', nullable: true })
  eventRefereeId!: number | null;

  @ManyToOne(() => EventReferee, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_referee_id',
    foreignKeyConstraintName: 'fk_match_seats_event_referee',
  })
  eventReferee!: Relation<EventReferee> | null;

  // Ai điền ghế: bốc thăm (AUTO) hay BTC làm tay (MANUAL).
  @Column({ type: 'enum', enum: [...SEAT_SOURCES], default: 'MANUAL' })
  source!: SeatSource;
}
