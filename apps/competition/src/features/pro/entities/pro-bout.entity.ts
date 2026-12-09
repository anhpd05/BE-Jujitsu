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
import {
  BOUT_METHODS,
  BOUT_WINNERS,
  type BoutMethod,
  type BoutWinner,
} from '../types/pro.types';
import { ProEvent } from './pro-event.entity';
import { ProFighter } from './pro-fighter.entity';

// Một trận trên thẻ đấu của event PRO. card_order 1..n (1 = trận mở màn); main event luôn đứng cuối.
// winner/method cùng null (chưa đấu) hoặc cùng có giá trị; service giữ luật này.
@Entity('pro_bouts')
@Index('idx_pro_bouts_event_id', ['eventId'])
@Index('idx_pro_bouts_red_fighter_id', ['redFighterId'])
@Index('idx_pro_bouts_blue_fighter_id', ['blueFighterId'])
export class ProBout extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  @ManyToOne(() => ProEvent, (event) => event.bouts, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_pro_bouts_event',
  })
  event!: Relation<ProEvent>;

  @Column({ name: 'red_fighter_id' })
  redFighterId!: number;

  @ManyToOne(() => ProFighter, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'red_fighter_id',
    foreignKeyConstraintName: 'fk_pro_bouts_red_fighter',
  })
  redFighter!: Relation<ProFighter>;

  @Column({ name: 'blue_fighter_id' })
  blueFighterId!: number;

  @ManyToOne(() => ProFighter, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'blue_fighter_id',
    foreignKeyConstraintName: 'fk_pro_bouts_blue_fighter',
  })
  blueFighter!: Relation<ProFighter>;

  @Column({ name: 'card_order', type: 'smallint' })
  cardOrder!: number;

  @Column({ name: 'is_main_event', default: false })
  isMainEvent!: boolean;

  @Column({ type: 'enum', enum: [...BOUT_WINNERS], nullable: true })
  winner!: BoutWinner | null;

  @Column({ type: 'enum', enum: [...BOUT_METHODS], nullable: true })
  method!: BoutMethod | null;
}
