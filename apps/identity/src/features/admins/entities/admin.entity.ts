import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Role } from '../../roles/entities/role.entity';
import type { AccountStatus } from '../../users/entities/user.entity';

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
