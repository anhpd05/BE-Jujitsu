import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@org/configuration/redis.module';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { validateEnv } from '../config/env.validation';
import { HealthController } from '../health/health.controller';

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
      useFactory: (config: ConfigService) =>
        buildTypeOrmModuleOptions(config.getOrThrow<string>('DATABASE_URL')),
    }),
    RedisModule,
    TerminusModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
