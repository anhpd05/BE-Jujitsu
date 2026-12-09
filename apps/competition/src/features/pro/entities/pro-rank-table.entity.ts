import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  JoinTable,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { CODE_MAX_LENGTH, NAME_MAX_LENGTH } from '../../../common/constants';
import { ProBout } from './pro-bout.entity';
import { ProRankRow } from './pro-rank-row.entity';

// Một bảng xếp hạng PRO (theo nội dung + hạng cân). counted_bouts: trận đã cộng điểm, "Tính lại điểm" bỏ qua chúng.
@Entity('pro_rank_tables')
@Index('uq_pro_rank_tables_code', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class ProRankTable extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: CODE_MAX_LENGTH })
  code!: string;

  @Column({ length: NAME_MAX_LENGTH })
  label!: string;

  // Lần công khai gần nhất; null = chưa công khai.
  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  // Lần đổi điểm gần nhất (tính lại, sửa tay), hiển thị "cập nhật dd/MM".
  @Column({ name: 'ranked_at', type: 'timestamptz', nullable: true })
  rankedAt!: Date | null;

  @OneToMany(() => ProRankRow, (row) => row.table)
  rows!: Relation<ProRankRow[]>;

  // Bảng nối không có cột thời gian: gỡ liên kết là xóa hẳn dòng nối (rules/kien-truc-code.md luật 12).
  @ManyToMany(() => ProBout)
  @JoinTable({
    name: 'pro_rank_counted_bouts',
    joinColumn: {
      name: 'table_id',
      foreignKeyConstraintName: 'fk_pro_rank_counted_bouts_table',
    },
    inverseJoinColumn: {
      name: 'bout_id',
      foreignKeyConstraintName: 'fk_pro_rank_counted_bouts_bout',
    },
  })
  countedBouts!: Relation<ProBout[]>;
}
