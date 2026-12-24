import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccessTokenVerifier } from '@org/guards/auth.guard';
import { JwksVerifier } from '@org/guards/jwks.verifier';
import { ScoreSocketProxy } from './score-socket.proxy';

// Cấp AccessTokenVerifier (kiểm JWT bằng JWKS của identity) cho middleware kiểm token gắn trong main.ts, và
// ScoreSocketProxy (WebSocket điểm trực tiếp) cho sự kiện 'upgrade' cũng gắn ở đó.
// Proxy và kiểm token là middleware Express gắn trong main.ts (phải chạy trước router của Nest), nên module chỉ có provider.
@Module({
  providers: [
    {
      provide: AccessTokenVerifier,
      inject: [ConfigService],
      // Tạo JwksVerifier với địa chỉ JWKS_URL đã kiểm lúc khởi động.
      useFactory: (config: ConfigService) =>
        new JwksVerifier(config.getOrThrow<string>('JWKS_URL')),
    },
    ScoreSocketProxy,
  ],
  exports: [AccessTokenVerifier, ScoreSocketProxy],
})
export class ProxyModule {}
