import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import {
  PERMISSION_APP_SERVICE_MAX_LENGTH,
  PERMISSION_CODE_MAX_LENGTH,
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
  type PermissionMethod,
} from '@org/contracts/permissions';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Một quyền = method + mẫu route (không có /api), giống cách guard so trong @org/guards/auth.guard.
// Tên index ghi rõ để khớp tên trên DB; bỏ tên thì migration-generate sinh lệnh xóa rồi tạo lại.
@Entity('permissions')
@Index('uq_permissions_method_path', ['method', 'path'], { unique: true }) // upsert của PermissionSyncService cần index này
@Index('uq_permissions_code', ['code'], { unique: true }) // FE và BE nhận ra quyền bằng code, không bằng id
export class Permission extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  // Tên quyền trong danh mục @org/contracts/permissions, vd 'USERS_UPDATE'; id khác nhau giữa các DB, code thì không.
  @Column({ length: PERMISSION_CODE_MAX_LENGTH })
  code!: string; // ví dụ : 'USERS_UPDATE'

  // Service sở hữu route, chỉ để CMS nhóm quyền; guard không đọc cột này.
  @Column({ name: 'app_service', length: PERMISSION_APP_SERVICE_MAX_LENGTH })
  appService!: string; // ví dụ : 'identity'

  @Column({ length: PERMISSION_MODULE_MAX_LENGTH })
  // Module sở hữu route, chỉ để CMS nhóm quyền; guard không đọc cột này.
  module!: string;

  @Column({ type: 'varchar', length: 10 })
  method!: PermissionMethod;

  @Column({ length: PERMISSION_PATH_MAX_LENGTH })
  path!: string;

  @Column({ length: PERMISSION_NAME_MAX_LENGTH })
  name!: string;
}
