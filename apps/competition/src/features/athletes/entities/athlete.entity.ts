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
  CCCD_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { Club } from '../../clubs/entities/club.entity';
import { Registration } from '../../registrations/entities/registration.entity';

// Giới tính VĐV; DTO dùng mảng này để kiểm giá trị client gửi. Cột giữ varchar(1): bảng đã có dữ liệu, đổi sang enum
// thì TypeORM xóa rồi tạo lại cột (rules/kien-truc-code.md luật 10).
export const ATHLETE_GENDERS = ['M', 'F'] as const;
export type AthleteGender = (typeof ATHLETE_GENDERS)[number];

// Hồ sơ gốc của một VĐV, thuộc đúng một CLB; VĐV không có tài khoản, BTC nhập.
// Hồ sơ đăng ký giải đọc bản này; trường nào có trong `snapshot` của hồ sơ đăng ký thì ghi đè cho riêng giải đó.
// Tên index, khóa ngoại ghi rõ để khớp tên trên DB; bỏ tên thì migration-generate sinh lệnh xóa rồi tạo lại.
@Entity('athletes')
@Index('idx_athletes_club_id', ['clubId'])
export class Athlete extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'club_id' })
  clubId!: number;

  // Relation<> để TypeORM không đọc kiểu Club lúc nạp file: club.entity và athlete.entity import lẫn nhau.
  // RESTRICT: không xóa cứng CLB còn VĐV (xóa mềm thì ClubsService tự kiểm trước).
  @ManyToOne(() => Club, (club) => club.athletes, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'club_id', foreignKeyConstraintName: 'fk_athletes_club' })
  club!: Relation<Club>;

  @Column({ name: 'full_name', length: NAME_MAX_LENGTH })
  fullName!: string;

  @Column({ type: 'varchar', length: 1 })
  gender!: AthleteGender;

  // Cột date: TypeORM trả chuỗi 'YYYY-MM-DD', không đổi sang Date nên không lệch múi giờ.
  @Column({ type: 'date', nullable: true })
  dob!: string | null;

  // Số CCCD; chuỗi rỗng khi chưa có. Không unique: cùng người có thể bị nhập ở hai CLB (giống mma-be).
  @Column({ length: CCCD_MAX_LENGTH, default: '' })
  cccd!: string;

  @Column({
    name: 'cccd_front_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  cccdFront!: string | null;

  @Column({
    name: 'cccd_back_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  cccdBack!: string | null;

  @Column({
    name: 'avatar_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  avatar!: string | null;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  // Hồ sơ đăng ký giải của VĐV; AthletesService kiểm còn hồ sơ trước khi xóa VĐV.
  @OneToMany(() => Registration, (registration) => registration.athlete)
  registrations!: Relation<Registration[]>;
}
