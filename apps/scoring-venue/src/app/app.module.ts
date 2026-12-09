import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RedisModule } from '@org/configuration/redis.module';
import { validateEnv } from '../config/env.validation';
import { HealthController } from '../core/health/health.controller';
import { DayPackageModule } from '../features/day-package/day-package.module';
import { DeskModule } from '../features/desk/desk.module';
import { MatchesModule } from '../features/matches/matches.module';

// Venue chạy một mình trên laptop sân: chỉ có Redis local, không Mongo, RabbitMQ, JWT (mất Internet vẫn chấm được).
@Module({
  imports: [
    // ignoreEnvFile: chỉ dùng env do Nx cấp (apps/scoring-venue/.env); Nest tự đọc .env thì file lạ có thể lấp chỗ biến
    // thiếu, làm hỏng bước kiểm env.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateEnv,
    }),
    // Redis local (docker-compose.venue.yml, AOF): gói ngày và mọi trạng thái của venue (REDIS_CLIENT dùng chung).
    RedisModule,
    // Gói ngày: nạp file vào Redis lúc khởi động, trả màn chọn sàn và thông tin trận.
    DayPackageModule,
    // Mã bàn trọng tài chính và trận đang chấm (mở trận, socket phát `state` cho mọi tab).
    DeskModule,
    MatchesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
