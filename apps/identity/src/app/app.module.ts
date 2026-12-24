import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@org/configuration/redis.module';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { AccessTokenGuard, AccessTokenVerifier } from '@org/guards/auth.guard';
import { validateEnv } from '../config/env.validation';
import { HealthController } from '../core/health/health.controller';
import { AdminsModule } from '../features/admins/admins.module';
import { AuthModule } from '../features/auth/auth.module';
import { MissionsModule } from '../features/missions/missions.module';
import { PermissionsModule } from '../features/permissions/permissions.module';
import { RewardsModule } from '../features/rewards/rewards.module';
import { RolesModule } from '../features/roles/roles.module';
import { SessionModule } from '../features/session/session.module';
import { TokenService } from '../features/session/token.service';
import { UsersModule } from '../features/users/users.module';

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
    // Module tính năng (src/features).
    SessionModule,
    AuthModule,
    UsersModule,
    AdminsModule,
    RolesModule,
    PermissionsModule,
    MissionsModule,
    RewardsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard (lib) xin AccessTokenVerifier → đưa TokenService: identity kiểm token bằng khóa của chính nó.
    // Service khác (competition) sẽ đưa class kiểm bằng khóa tải qua JWKS.
    { provide: AccessTokenVerifier, useExisting: TokenService },
    // Guard chạy trước mọi route; route nào không khai @Public/@UserRoute/@AdminRoute bị chặn 403 (R8).
    { provide: APP_GUARD, useClass: AccessTokenGuard }, // dùng global guard để mọi route đều bị chặn, không cần khai trong mỗi module
  ],
})
export class AppModule {}
