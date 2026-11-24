import type { Role } from '../entities/role.entity';

// Role kèm số admin chưa xóa đang giữ nó; controller đổi sang response.
export interface IRoleWithCount {
  role: Role;
  adminCount: number;
}
