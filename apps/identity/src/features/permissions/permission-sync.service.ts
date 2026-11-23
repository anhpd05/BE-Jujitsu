import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { PermissionsRepository } from './permissions.repository';

// Mỗi lần identity khởi động: quét route @AdminRoute({ module, name }) rồi ghi vào bảng permissions,
// CMS luôn thấy đủ quyền để gán cho role mà không phải khai tay. Route bị xóa khỏi code thì KHÔNG xóa quyền:
// role_permissions để ON DELETE CASCADE, xóa quyền là mất luôn quyền đã gán; cần thì dọn tay.
@Injectable()
export class PermissionSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PermissionSyncService.name);

  constructor(
    private readonly adminRouteScanner: AdminRouteScanner,
    private readonly permissions: PermissionsRepository,
  ) {}

  // NestJS tự gọi 1 lần lúc khởi động, sau khi mọi module đã sẵn sàng và trước khi nhận request.
  // Lỗi ở đây (DB, @AdminRoute khai sai) làm app dừng khởi động: lỗi hiện ngay trong log deploy.
  async onApplicationBootstrap() {
    await this.syncAdminRoutePermissions();
  }

  // Quét route @AdminRoute({ module, name }) của identity rồi ghi vào bảng permissions; log số quyền đã đồng bộ.
  private async syncAdminRoutePermissions(): Promise<void> {
    const routes = this.adminRouteScanner.scanAdminRoutes();
    if (routes.length > 0) await this.permissions.upsertPermissions(routes);
    this.logger.log(`Đồng bộ ${routes.length} quyền từ @AdminRoute`);
  }
}
