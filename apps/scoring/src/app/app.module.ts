import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { TerminusModule } from '@nestjs/terminus';
import { AccessTokenGuard, AccessTokenVerifier } from '@org/guards/auth.guard';
import { JwksVerifier } from '@org/guards/jwks.verifier';
import { MONGO_SERVER_SELECTION_TIMEOUT_MS } from '../common/constants';
import { validateEnv } from '../config/env.validation';
import { AdminRouteCheckModule } from '../core/admin-routes/admin-route-check.module';
import { HealthController } from '../core/health/health.controller';
import { MatchesModule } from '../features/matches/matches.module';

@Module({
  imports: [
    // ignoreEnvFile: chỉ dùng env do Nx (dev) hoặc Docker (VPS) cấp; Nest tự đọc .env thì file lạ có thể lấp chỗ biến thiếu, làm hỏng bước kiểm env.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateEnv,
    }),
    // Mongo scoring_db: phiếu đã duyệt từng hiệp và kết quả trận. Scoring không dùng Postgres.
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      // Quá 10 giây chưa chọn được server Mongo thì báo lỗi, không treo request.
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGO_URL'),
        serverSelectionTimeoutMS: MONGO_SERVER_SELECTION_TIMEOUT_MS,
      }),
    }),
    // Cung cấp HealthCheckService, MongooseHealthIndicator cho /health.
    TerminusModule,
    // Kiểm route @AdminRoute khớp danh mục quyền mỗi lần khởi động.
    AdminRouteCheckModule,
    // Phiếu đã duyệt từng hiệp và kết quả trận (Mongo).
    MatchesModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard (lib) xin AccessTokenVerifier → đưa JwksVerifier: scoring không giữ khóa, tải khóa công khai của identity qua JWKS.
    {
      provide: AccessTokenVerifier,
      inject: [ConfigService],
      // Tạo JwksVerifier với địa chỉ JWKS_URL đã kiểm lúc khởi động.
      useFactory: (config: ConfigService) =>
        new JwksVerifier(config.getOrThrow<string>('JWKS_URL')),
    },
    // Guard chạy trước mọi route; route nào không khai @Public/@UserRoute/@AdminRoute bị chặn 403.
    { provide: APP_GUARD, useClass: AccessTokenGuard },
  ],
})
export class AppModule {}
