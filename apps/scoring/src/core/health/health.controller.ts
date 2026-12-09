import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  MongooseHealthIndicator,
} from '@nestjs/terminus';
import { Public } from '@org/guards/auth.guard';
import { DB_PING_TIMEOUT_MS } from '../../common/constants';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly mongo: MongooseHealthIndicator,
  ) {}

  // Kiểm tra scoring còn sống: ping Mongo scoring_db, trả trạng thái ok hoặc lỗi 503 nếu Mongo không trả lời.
  // Docker healthcheck gọi không kèm token.
  @Public()
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.mongo.pingCheck('scoring_db', { timeout: DB_PING_TIMEOUT_MS }),
    ]);
  }
}
