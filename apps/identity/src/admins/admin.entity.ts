import {
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
  type RoleCode,
} from '@org/guards/auth.model';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { AccountStatus } from '../users/user.entity';

// Một quyền = method + mẫu route (không có /api), giống cách guard so trong @org/guards/auth.guard.
@Entity('permissions')
export class Permission {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: PERMISSION_MODULE_MAX_LENGTH })
  module!: string;

  @Column({ length: 10 })
  method!: string;

  @Column({ length: PERMISSION_PATH_MAX_LENGTH })
  path!: string;

  @Column({ length: PERMISSION_NAME_MAX_LENGTH })
  name!: string;
}

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 32 })
  code!: RoleCode;

  @Column({ length: 100 })
  name!: string;

  @ManyToMany(() => Permission)
  @JoinTable({
    name: 'role_permissions',
    joinColumn: { name: 'role_id' },
    inverseJoinColumn: { name: 'permission_id' },
  })
  permissions!: Permission[];
}

@Entity('admins')
export class Admin {
  @PrimaryColumn({ length: 35 })
  id!: string;

  @Column({ length: 254 })
  email!: string;

  @Column({ name: 'password_hash', length: 72, select: false })
  passwordHash!: string;

  @Column({ name: 'full_name', length: 100 })
  fullName!: string;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: AccountStatus;

  @Column({ name: 'role_id' })
  roleId!: number;

  @ManyToOne(() => Role)
  @JoinColumn({ name: 'role_id' })
  role!: Role;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
