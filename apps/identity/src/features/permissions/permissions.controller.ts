import { Controller, Get } from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { PermissionsService } from './permissions.service';
import type { ICatalogPermission } from './types/permissions.types';

// Admin CMS xem danh mục quyền để gán cho role.
@Controller('admin/permissions')
export class AdminPermissionsController {
  constructor(private readonly permissionCatalog: PermissionsService) {}

  // Trả danh mục quyền (chỉ quyền có trong danh mục code), mỗi quyền kèm id các quyền phải bật kèm.
  @AdminRoute('PERMISSIONS_LIST')
  @Get()
  async listPermissions() {
    const catalog = await this.permissionCatalog.listCatalog();
    return catalog.map(toPermissionResponse);
  }
}

// Đổi một quyền trong danh mục sang response (snake_case).
function toPermissionResponse({ permission, requireIds }: ICatalogPermission) {
  return {
    id: permission.id,
    code: permission.code,
    app_service: permission.appService,
    module: permission.module,
    method: permission.method,
    path: permission.path,
    name: permission.name,
    requires: requireIds,
  };
}
