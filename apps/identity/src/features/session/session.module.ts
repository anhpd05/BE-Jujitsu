import { Module } from '@nestjs/common';
import { JwksController } from './jwks.controller';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

// Vòng đời phiên đăng nhập: SessionService (phiên Redis, xoay refresh token), TokenService (ký, kiểm access token), JWKS.
// TokenService được export để app.module đưa làm AccessTokenVerifier cho guard toàn app.
// REDIS_CLIENT đến từ RedisModule (@Global) import ở app.module.
@Module({
  controllers: [JwksController],
  providers: [SessionService, TokenService],
  exports: [SessionService, TokenService],
})
export class SessionModule {}
