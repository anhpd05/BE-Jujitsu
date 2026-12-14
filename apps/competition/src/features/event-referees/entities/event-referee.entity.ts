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
  REFEREE_NOTE_MAX_LENGTH,
  CLUB_SHORT_NAME_MAX_LENGTH,
} from '../../../common/constants';
import { Event } from '../../events/entities/event.entity';
import { Referee } from '../../referees/entities/referee.entity';

// Một trọng tài trong một giải: chụp lại hồ sơ gốc lúc thêm vào giải (tên, hạng, đơn vị...) để sửa hồ sơ sau này không
// đổi giải đang diễn ra. Mỗi hồ sơ chỉ nằm một lần trong một giải chưa xóa.
// Tên index, khóa ngoại ghi rõ để khớp tên trên DB; bỏ tên thì migration-generate sinh lệnh xóa rồi tạo lại.
@Entity('event_referees')
@Index('uq_event_referees_event_referee', ['eventId', 'refereeId'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_event_referees_referee_id', ['refereeId'])
export class EventReferee extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'event_id' })
  eventId!: number;

  // RESTRICT: không xóa cứng giải còn trọng tài (xóa mềm thì giữ nguyên khóa).
  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_event_referees_event',
  })
  event!: Relation<Event>;

  @Column({ name: 'referee_id' })
  refereeId!: number;

  @ManyToOne(() => Referee, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'referee_id',
    foreignKeyConstraintName: 'fk_event_referees_referee',
  })
  referee!: Relation<Referee>;

  // Bản chụp hồ sơ lúc thêm vào giải (BTC sửa riêng cho giải này được).
  @Column({ name: 'full_name', length: NAME_MAX_LENGTH })
  fullName!: string;

  @Column({ length: LEVEL_MAX_LENGTH, default: '' })
  level!: string;

  @Column({ length: NATIONALITY_MAX_LENGTH, default: '' })
  nationality!: string;

  @Column({ name: 'birth_year', type: 'int', nullable: true })
  birthYear!: number | null;

  // Đơn vị lúc chụp: giữ id để so với đơn vị hiện tại của hồ sơ (lệch thì báo drift), kèm tên để hiển thị khi CLB bị xóa.
  // Hồ sơ chưa có đơn vị vẫn thêm được vào giải: club_id null, tên và tên viết tắt là chuỗi rỗng.
  @Column({ name: 'club_id', type: 'int', nullable: true })
  clubId!: number | null;

  @Column({ name: 'club_name', length: NAME_MAX_LENGTH })
  clubName!: string;

  @Column({
    name: 'club_short_name',
    length: CLUB_SHORT_NAME_MAX_LENGTH,
    default: '',
  })
  clubShortName!: string;

  @Column({ name: 'captured_at', type: 'timestamptz' })
  capturedAt!: Date;

  // Trọng tài trung lập (không thuộc đơn vị nào đang thi đấu trong giải).
  @Column({ name: 'is_neutral', default: false })
  isNeutral!: boolean;

  @Column({ length: REFEREE_NOTE_MAX_LENGTH, default: '' })
  note!: string;
}
