import { Module } from '@nestjs/common';
import { SessionService } from './session.service';

// REDIS_CLIENT đến từ RedisModule (@Global) import ở app.module.
@Module({
  providers: [SessionService],
  exports: [SessionService],
})
export class SessionModule {}
