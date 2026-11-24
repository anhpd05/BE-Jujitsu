import type { Permission } from '../entities/permission.entity';

// Một quyền trong danh mục và id các quyền nó cần bật kèm (đã đổi code → id theo DB này).
export interface ICatalogPermission {
  permission: Permission;
  requireIds: number[];
}
