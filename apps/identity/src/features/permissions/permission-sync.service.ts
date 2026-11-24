import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ALL_PERMISSIONS } from '@org/contracts/permissions';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { API_PREFIX } from '@org/guards/auth.model';
import { Repository } from 'typeorm';
import { Permission } from './entities/permission.entity';

// Mỗi lần identity khởi động: kiểm route @AdminRoute('<code>') của identity khớp danh mục, rồi ghi toàn bộ danh mục
// @org/contracts/permissions (mọi service) vào bảng permissions, để CMS có đủ quyền để gán. Quyền bị bỏ khỏi danh mục
// thì KHÔNG xóa: role_permissions để ON DELETE CASCADE, xóa quyền là mất luôn quyền đã gán; cần thì dọn tay.
@Injectable()
export class PermissionSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PermissionSyncService.name);

  constructor(
    private readonly adminRouteScanner: AdminRouteScanner,
    @InjectRepository(Permission)
    private readonly permissions: Repository<Permission>,
  ) {}

  // NestJS tự gọi 1 lần lúc khởi động, sau khi mọi module đã sẵn sàng và trước khi nhận request.
  // Lỗi ở đây (DB, @AdminRoute lệch danh mục) làm app dừng khởi động: lỗi hiện ngay trong log deploy.
  async onApplicationBootstrap() {
    await this.syncAdminRoutePermissions();
  }

  // Kiểm route của identity (lệch thì ném lỗi, app dừng), rồi upsert mọi quyền theo method + path; log số quyền.
  private async syncAdminRoutePermissions(): Promise<void> {
    // B1. Kiểm nhãn @AdminRoute trên các route khớp danh mục; lệch thì ném lỗi → app dừng
    const routes = this.adminRouteScanner.scanAdminRoutes({
      globalPrefix: API_PREFIX,
    });
    // B2. Đổi danh mục trong lib thành 9 dòng chuẩn bị ghi DB
    const rows = Object.entries(ALL_PERMISSIONS).map(([code, def]) => ({
      code,
      appService: def.appService,
      module: def.module,
      method: def.method,
      path: def.path,
      name: def.name,
    }));

    // B3. Ghi vào bảng: chưa có thì thêm, có rồi thì cập nhật, giống hệt thì bỏ qua
    await this.permissions.upsert(rows, {
      conflictPaths: ['method', 'path'],
      // Dòng không đổi thì không ghi lại: identity khởi động mỗi lần deploy, tránh ghi lại cả bảng vô ích.
      skipUpdateIfNoValuesChanged: true,
    });
    this.logger.log(
      `Đồng bộ ${rows.length} quyền từ danh mục (identity có ${routes.length} route @AdminRoute)`,
    );
  }
}
