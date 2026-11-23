import { Controller, Get } from '@nestjs/common';

// Docker/Coolify gọi để biết gateway còn sống. Không gọi tới service phía sau: một service chết không làm gateway bị khởi động lại.
@Controller('health')
export class HealthController {
  // Trả { status: 'ok' } khi tiến trình gateway còn chạy.
  @Get()
  check() {
    return { status: 'ok' };
  }
}
