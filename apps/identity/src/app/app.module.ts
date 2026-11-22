import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@org/configuration/redis.module';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { AccessTokenGuard, AccessTokenVerifier } from '@org/guards/auth.guard';
import { AuthModule } from '../auth/auth.module';
import { validateEnv } from '../config/env.validation';
import { HealthController } from '../health/health.controller';
import { MeModule } from '../me/me.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { TokenModule } from '../token/token.module';
import { TokenService } from '../token/token.service';

@Module({
  imports: [
    // ignoreEnvFile: chỉ dùng env do Nx (dev) hoặc Docker (VPS) cấp; Nest tự đọc .env thì file lạ có thể lấp chỗ biến thiếu, làm hỏng bước kiểm env.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateEnv,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      // Tạo cấu hình kết nối Postgres từ biến DATABASE_URL.
      useFactory: (config: ConfigService) =>
        buildTypeOrmModuleOptions(config.getOrThrow<string>('DATABASE_URL')),
    }),
    RedisModule,
    TerminusModule,
    // Module tính năng; users, admins, session, login-attempts được các module này import.
    TokenModule,
    AuthModule,
    MeModule,
    PermissionsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard (lib) xin AccessTokenVerifier → đưa TokenService: identity kiểm token bằng khóa của chính nó.
    // Service khác (competition) sẽ đưa class kiểm bằng khóa tải qua JWKS.
    { provide: AccessTokenVerifier, useExisting: TokenService },
    // Guard chạy trước mọi route; route nào không khai @Public/@UserRoute/@AdminRoute bị chặn 403 (R8).
    { provide: APP_GUARD, useClass: AccessTokenGuard },
  ],
})
export class AppModule {}
