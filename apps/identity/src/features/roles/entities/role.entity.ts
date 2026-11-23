import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import type { RoleCode } from '@org/guards/auth.model';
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

  @Column({ type: 'varchar', length: 32 })
  code!: RoleCode;

  @Column({ length: 100 })
  name!: string;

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
