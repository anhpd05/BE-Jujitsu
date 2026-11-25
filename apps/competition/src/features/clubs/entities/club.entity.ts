import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  CLUB_SHORT_NAME_MAX_LENGTH,
  COLOR_LENGTH,
  DEFAULT_CLUB_COLOR,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { Athlete } from '../../athletes/entities/athlete.entity';

// CLB (đơn vị) của VĐV; CLB không có tài khoản, BTC nhập và quản lý.
// Entity là chuẩn của bảng: đổi cột ở đây rồi chạy competition:migration-generate. Tên viết tắt không trùng giữa các CLB
// chưa xóa (không phân biệt hoa thường, bỏ qua chuỗi rỗng): index uq_clubs_short_name_ci nằm trong migration, decorator
// không khai được index theo biểu thức nên không có ở đây.
// Các cột chữ tùy chọn lưu chuỗi rỗng thay vì NULL vì FE gửi và nhận chuỗi rỗng khi chưa có.
@Entity('clubs')
export class Club extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: NAME_MAX_LENGTH })
  name!: string;

  @Column({
    name: 'short_name',
    length: CLUB_SHORT_NAME_MAX_LENGTH,
    default: '',
  })
  shortName!: string;

  @Column({ length: SHORT_TEXT_MAX_LENGTH, default: '' })
  city!: string;

  // Email liên hệ, không phải tài khoản đăng nhập.
  @Column({ length: EMAIL_MAX_LENGTH, default: '' })
  email!: string;

  @Column({ name: 'contact_name', length: SHORT_TEXT_MAX_LENGTH, default: '' })
  contactName!: string;

  @Column({ name: 'contact_phone', length: PHONE_MAX_LENGTH, default: '' })
  contactPhone!: string;

  // Màu nhận diện CLB (#RRGGBB) cho thanh màu trên CMS.
  @Column({ length: COLOR_LENGTH, default: DEFAULT_CLUB_COLOR })
  color!: string;

  @OneToMany(() => Athlete, (athlete) => athlete.club)
  athletes!: Relation<Athlete[]>;
}
