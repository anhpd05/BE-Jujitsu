import type { AccountStatus } from '../../users/entities/user.entity';

// Trường admin được sửa; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IAdminChanges {
  roleId?: number;
  status?: AccountStatus;
}

// Dữ liệu tạo tài khoản admin (mật khẩu còn ở dạng chữ, service băm trước khi lưu).
export interface IAdminCreateInput {
  email: string;
  password: string;
  fullName: string;
  roleId: number;
}
