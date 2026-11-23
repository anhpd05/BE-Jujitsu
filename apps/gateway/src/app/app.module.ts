import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateGatewayEnv } from '../config/env.validation';
import { HealthController } from '../core/health/health.controller';
import { ProxyModule } from '../features/proxy/proxy.module';

@Module({
  imports: [
    // ignoreEnvFile: chỉ dùng env do Nx (dev) hoặc Docker (VPS) cấp; thiếu biến thì gateway dừng ngay lúc khởi động.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateGatewayEnv,
    }),
    ProxyModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
