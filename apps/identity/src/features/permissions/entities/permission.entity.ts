import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
  type PermissionMethod,
} from '@org/guards/auth.model';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Một quyền = method + mẫu route (không có /api), giống cách guard so trong @org/guards/auth.guard.
// Tên index ghi rõ để khớp tên trên DB; bỏ tên thì migration-generate sinh lệnh xóa rồi tạo lại.
@Entity('permissions')
@Index('uq_permissions_method_path', ['method', 'path'], { unique: true }) // upsert của PermissionSyncService cần index này
export class Permission extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: PERMISSION_MODULE_MAX_LENGTH })
  module!: string;

  @Column({ type: 'varchar', length: 10 })
  method!: PermissionMethod;

  @Column({ length: PERMISSION_PATH_MAX_LENGTH })
  path!: string;

  @Column({ length: PERMISSION_NAME_MAX_LENGTH })
  name!: string;
}
