import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { Public } from '@org/guards/auth.guard';
import { DB_PING_TIMEOUT_MS } from '../../common/constants';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
  ) {}

  // Kiểm tra competition còn sống: ping DB, trả trạng thái ok hoặc lỗi 503 nếu DB không trả lời.
  // Docker healthcheck gọi không kèm token.
  @Public()
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () =>
        this.db.pingCheck('competition_db', { timeout: DB_PING_TIMEOUT_MS }),
    ]);
  }
}
