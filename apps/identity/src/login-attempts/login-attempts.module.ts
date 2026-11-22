import { Module } from '@nestjs/common';
import { LoginAttemptsService } from './login-attempts.service';

// REDIS_CLIENT đến từ RedisModule (@Global) import ở app.module.
@Module({
  providers: [LoginAttemptsService],
  exports: [LoginAttemptsService],
})
export class LoginAttemptsModule {}
