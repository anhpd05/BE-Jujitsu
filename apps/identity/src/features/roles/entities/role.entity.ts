import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { ROLE_CODE_MAX_LENGTH } from '@org/guards/auth.model';
import {
  Column,
  Entity,
  Index,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Permission } from '../../permissions/entities/permission.entity';

@Entity('roles')
@Index('uq_roles_code', ['code'], { unique: true })
export class Role extends TimestampedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: ROLE_CODE_MAX_LENGTH })
  code!: string;

  @Column({ length: 100 })
  name!: string;

  // Role hệ thống (SUPER_ADMIN, ADMIN, STAFF; seed đặt true): không đổi tên, không xóa được.
  @Column({ name: 'is_system', default: false })
  isSystem!: boolean;

  // Bảng nối role_permissions: TypeORM tự thêm index cho 2 cột và FK ON DELETE CASCADE (xóa role/quyền thì xóa dòng nối).
  @ManyToMany(() => Permission)
  @JoinTable({
    name: 'role_permissions',
    joinColumn: {
      name: 'role_id',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_role_permissions_role',
    },
    inverseJoinColumn: {
      name: 'permission_id',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_role_permissions_permission',
    },
  })
  permissions!: Permission[];
}
