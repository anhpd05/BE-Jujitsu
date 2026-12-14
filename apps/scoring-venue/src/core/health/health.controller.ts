import {
  Controller,
  Get,
  Inject,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { EVENT_PACKAGE_KEY } from '../../common/constants';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  // Kiểm venue còn sống: ping Redis local và xem đã có lịch giải chưa. Redis không trả lời → 503 REDIS_UNAVAILABLE.
  @Get()
  async check() {
    try {
      await this.redis.ping();
      // EXISTS trả số khóa có thật trong danh sách hỏi: 1 = đã có lịch giải. Giữ tên trường `dayPackage` để không đổi
      // hợp đồng /health.
      const hasEventPackage =
        (await this.redis.exists(EVENT_PACKAGE_KEY)) === 1;
      return { status: 'ok', redis: true, dayPackage: hasEventPackage };
    } catch (err) {
      // Client tắt hàng chờ offline nên Redis chết thì lệnh báo lỗi ngay, không treo /health.
      this.logger.warn(
        `Redis không trả lời: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ServiceUnavailableException('REDIS_UNAVAILABLE');
    }
  }
}
