import { TimestampedEntity } from '@org/configuration/timestamped.entity';
import { Column, Entity, PrimaryColumn } from 'typeorm';

// Trạng thái tài khoản fan/admin; DTO dùng mảng này để kiểm giá trị client gửi.
export const ACCOUNT_STATUSES = ['ACTIVE', 'LOCKED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

// Entity là chuẩn của bảng: đổi cột, ràng buộc ở đây rồi chạy identity:migration-generate để sinh migration.
// Email không trùng (không phân biệt hoa thường): index uq_users_email_ci trên lower("email") nằm trong migration init,
// decorator không khai được index theo biểu thức nên không có ở đây.
@Entity('users')
export class User extends TimestampedEntity {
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

  // Link ảnh đại diện trên Cloudinary; null là chưa có ảnh.
  @Column({ name: 'avatar_url', type: 'varchar', length: 500, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: AccountStatus;
}
