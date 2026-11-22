import { Controller, Get } from '@nestjs/common';

// Docker/Coolify gọi để biết gateway còn sống. Không gọi tới service phía sau: một service chết không làm gateway bị khởi động lại.
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}
