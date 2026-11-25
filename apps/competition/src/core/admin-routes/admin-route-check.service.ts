import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { API_GLOBAL_PREFIX } from '../../common/constants';

// Mỗi lần competition khởi động: kiểm mọi route @AdminRoute('<code>') của competition khớp danh mục quyền
// @org/contracts/permissions (đúng method + path). Chỉ kiểm: ghi danh mục vào bảng permissions là việc của identity.
@Injectable()
export class AdminRouteCheckService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminRouteCheckService.name);

  constructor(private readonly adminRouteScanner: AdminRouteScanner) {}

  // NestJS tự gọi 1 lần lúc khởi động. Route lệch danh mục thì ném lỗi, app dừng: lỗi hiện ngay trong log deploy.
  onApplicationBootstrap(): void {
    const routes = this.adminRouteScanner.scanAdminRoutes({
      globalPrefix: API_GLOBAL_PREFIX,
    });
    this.logger.log(`${routes.length} route @AdminRoute khớp danh mục quyền`);
  }
}
