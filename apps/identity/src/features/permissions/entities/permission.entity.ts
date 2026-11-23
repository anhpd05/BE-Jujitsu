import {
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
} from '@org/guards/auth.model';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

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
