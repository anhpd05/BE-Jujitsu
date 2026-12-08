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
  LEVEL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NATIONALITY_MAX_LENGTH,
} from '../../../common/constants';
import { Club } from '../../clubs/entities/club.entity';

// Hồ sơ gốc của một trọng tài trong hệ thống (không gắn với giải nào); trọng tài không có tài khoản, BTC nhập.
// Giải chụp lại hồ sơ này lúc thêm trọng tài vào giải (event_referees), nên sửa hồ sơ không đổi giải đang diễn ra.
// Tên index, khóa ngoại ghi rõ để khớp tên trên DB; bỏ tên thì migration-generate sinh lệnh xóa rồi tạo lại.
@Entity('referees')
@Index('idx_referees_club_id', ['clubId'])
export class Referee extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'full_name', length: NAME_MAX_LENGTH })
  fullName!: string;

  // Hạng trọng tài (Quốc gia, Quốc tế...); chuỗi rỗng khi chưa có vì FE gửi và nhận chuỗi rỗng.
  @Column({ length: LEVEL_MAX_LENGTH, default: '' })
  level!: string;

  @Column({ length: NATIONALITY_MAX_LENGTH, default: '' })
  nationality!: string;

  @Column({ name: 'birth_year', type: 'int', nullable: true })
  birthYear!: number | null;

  // Đơn vị (CLB) của trọng tài; null = chưa có, phải đặt trước khi thêm vào giải.
  @Column({ name: 'club_id', type: 'int', nullable: true })
  clubId!: number | null;

  // SET NULL: xóa cứng CLB thì hồ sơ về "chưa có đơn vị" (xóa mềm thì giữ nguyên khóa).
  @ManyToOne(() => Club, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'club_id',
    foreignKeyConstraintName: 'fk_referees_club',
  })
  club!: Relation<Club> | null;
}
