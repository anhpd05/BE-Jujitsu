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
  NAME_MAX_LENGTH,
  PRO_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { ProFighter } from './pro-fighter.entity';
import { ProRankTable } from './pro-rank-table.entity';

// Một dòng bảng xếp hạng. Giữ tên, đơn vị riêng: dòng có thể là người ngoài hệ thống (fighter_id null) hoặc võ sĩ đã
// xóa. position: thứ tự hiển thị, chỉ sắp lại theo điểm khi "Tính lại điểm".
@Entity('pro_rank_rows')
@Index('idx_pro_rank_rows_table_id', ['tableId'])
@Index('idx_pro_rank_rows_fighter_id', ['fighterId'])
export class ProRankRow extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'table_id' })
  tableId!: number;

  @ManyToOne(() => ProRankTable, (table) => table.rows, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'table_id',
    foreignKeyConstraintName: 'fk_pro_rank_rows_table',
  })
  table!: Relation<ProRankTable>;

  @Column({ name: 'fighter_id', type: 'int', nullable: true })
  fighterId!: number | null;

  @ManyToOne(() => ProFighter, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'fighter_id',
    foreignKeyConstraintName: 'fk_pro_rank_rows_fighter',
  })
  fighter!: Relation<ProFighter> | null;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({ length: PRO_SHORT_TEXT_MAX_LENGTH })
  unit!: string;

  @Column({ type: 'int', default: 0 })
  points!: number;

  // Số bậc lên (+) hoặc xuống (−) ở lần tính lại gần nhất.
  @Column({ type: 'smallint', default: 0 })
  move!: number;

  @Column({ type: 'smallint' })
  position!: number;
}
