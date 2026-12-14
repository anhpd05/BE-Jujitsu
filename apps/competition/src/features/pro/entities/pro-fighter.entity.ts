import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PRO_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { FIGHTER_CORNERS, type FighterCorner } from '../types/pro.types';

// Hồ sơ võ sĩ PRO. base_* là thành tích trước khi có hệ thống; thành tích trả ra = base_* + kết quả trên thẻ đấu.
@Entity('pro_fighters')
export class ProFighter extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'full_name', length: NAME_MAX_LENGTH })
  fullName!: string;

  @Column({
    type: 'varchar',
    length: PRO_SHORT_TEXT_MAX_LENGTH,
    nullable: true,
  })
  nickname!: string | null;

  // Hạng cân dạng chữ tự do ("66kg", "Nữ 52kg") như CMS nhập.
  @Column({ length: PRO_SHORT_TEXT_MAX_LENGTH })
  division!: string;

  // Đơn vị viết tắt (HN, HCM...), chữ tự do, không nối bảng clubs.
  @Column({ length: PRO_SHORT_TEXT_MAX_LENGTH })
  unit!: string;

  // Ảnh võ sĩ (URL Cloudinary do CMS tải lên); null = chưa có.
  @Column({
    name: 'photo_url',
    type: 'varchar',
    length: IMAGE_URL_MAX_LENGTH,
    nullable: true,
  })
  photoUrl!: string | null;

  @Column({ type: 'enum', enum: [...FIGHTER_CORNERS], default: 'RED' })
  corner!: FighterCorner;

  @Column({ type: 'smallint', nullable: true })
  rank!: number | null;

  @Column({ name: 'base_win', type: 'smallint', default: 0 })
  baseWin!: number;

  @Column({ name: 'base_loss', type: 'smallint', default: 0 })
  baseLoss!: number;

  @Column({ name: 'base_draw', type: 'smallint', default: 0 })
  baseDraw!: number;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;
}
