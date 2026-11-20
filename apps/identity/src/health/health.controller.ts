// GET /api/health — "identity còn khỏe không?" (Docs/kien-truc/03, mục "Phân biệt lỗi và /health")
//
//   Docker healthcheck / curl
//        ▼
//   check() → Terminus pingCheck('identity_db') → SELECT 1 tới PostgreSQL
//        ├─ trả lời trong 1,5s → 200 { status: "ok" }
//        ├─ lỗi kết nối        → 503 { status: "error" }
//        └─ quá 1,5s           → 503  ← DB treo thì /health KHÔNG treo theo
//
// Dùng @nestjs/terminus 11 (thư viện health check chính thức của NestJS, cùng major với Nest 11).
import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';

const DB_PING_TIMEOUT_MS = 1500; // ← Docker hỏi vài giây một lần; quá 1,5s coi như DB không sẵn sàng

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService, //   ← gom kết quả, tự trả 200 hoặc 503
    private readonly db: TypeOrmHealthIndicator, //   ← biết cách ping DB qua kết nối TypeORM đang có
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.db.pingCheck('identity_db', { timeout: DB_PING_TIMEOUT_MS }), // ← thêm kho khác thì thêm dòng vào đây
    ]);
  }
}
