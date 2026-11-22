import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export type AccountStatus = 'ACTIVE' | 'LOCKED';

// Bảng tạo bằng migration (core/database/1763700000000-init-identity.ts); entity chỉ để đọc ghi.
@Entity('users')
export class User {
  @PrimaryColumn({ length: 35 })
  id!: string;

  @Column({ length: 254 })
  email!: string;

  // select: false → find() thường không trả cột này; chỉ lúc đăng nhập mới xin riêng.
  @Column({ name: 'password_hash', length: 72, select: false })
  passwordHash!: string;

  @Column({ name: 'full_name', length: 100 })
  fullName!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: AccountStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
