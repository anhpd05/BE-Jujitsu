import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  CODE_MAX_LENGTH,
  DEFAULT_ROUND_COUNT,
  DEFAULT_ROUND_SECONDS,
  DISCIPLINE_SHORT_CODE_MAX_LENGTH,
  SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { Category } from '../../categories/entities/category.entity';

// Loại hình thi đấu (vd. Ne-Waza, Fighting, Duo System): danh mục chung của mọi giải, hạng mục chọn một loại hình.
// Entity là chuẩn của bảng: đổi cột ở đây rồi chạy competition:migration-generate.
// Mã không trùng giữa các loại hình chưa xóa (xóa mềm rồi thì mã dùng lại được); service lưu mã chữ hoa.
@Entity('disciplines')
@Index('uq_disciplines_code', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class Discipline extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: CODE_MAX_LENGTH })
  code!: string;

  @Column({ length: SHORT_TEXT_MAX_LENGTH })
  name!: string;

  // Mã ngắn ghép vào mã hạng mục, vd. 'FS' → 'FSM62'.
  @Column({
    name: 'short_code',
    length: DISCIPLINE_SHORT_CODE_MAX_LENGTH,
    default: '',
  })
  shortCode!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  // Thứ tự hiện trên CMS và khi sắp xếp hạng mục: nhỏ đứng trước.
  @Column({ name: 'display_order', type: 'int', default: 0 })
  displayOrder!: number;

  // Tắt thì không chọn được khi tạo hạng mục mới, hạng mục cũ vẫn giữ.
  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  // Cấu hình hiệp cho mọi trận của loại hình: số hiệp và số giây mỗi hiệp; scoring dùng để chạy đồng hồ.
  @Column({
    name: 'round_count',
    type: 'smallint',
    default: DEFAULT_ROUND_COUNT,
  })
  roundCount!: number;

  @Column({
    name: 'round_seconds',
    type: 'int',
    default: DEFAULT_ROUND_SECONDS,
  })
  roundSeconds!: number;

  @OneToMany(() => Category, (category) => category.discipline)
  categories!: Relation<Category[]>;
}
