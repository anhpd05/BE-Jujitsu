import type { AccountStatus, User } from '../entities/user.entity';

// Điều kiện lọc danh sách fan; controller đổi từ query (snake_case) sang dạng này.
export interface IUserListFilter {
  page: number;
  limit: number;
  search?: string;
  status?: AccountStatus;
  includeDeleted: boolean;
}

// Một trang danh sách fan và tổng số fan khớp điều kiện.
export interface IUserListPage {
  items: User[];
  total: number;
  page: number;
  limit: number;
}

// Trường admin được sửa; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IUserChanges {
  fullName?: string;
  phone?: string;
  status?: AccountStatus;
}
