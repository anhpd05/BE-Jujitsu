import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { validateEnv } from '../config/env.validation';
import { HealthController } from '../health/health.controller';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    // ② GIAO: NestJS chạy validateEnv(process.env) lúc khởi động
    //    đúng → cất { PORT: 3001, DATABASE_URL: "postgresql://…" } vào ConfigService (cái tủ)
    //    sai  → báo mọi lỗi một lần, app dừng
    // ignoreEnvFile: env do Nx (dev) hoặc Docker (VPS) cấp; để Nest tự đọc .env ở gốc repo thì dễ nạp nhầm biến.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateEnv,
    }),
    // ③ LẤY RA và KẾT NỐI: Nest chỉ gọi useFactory sau khi env đã nạp và kiểm xong.
    TypeOrmModule.forRootAsync({
      // ← "NestJS ơi, đưa tôi cái tủ"
      inject: [ConfigService],
      // ← NestJS đưa tủ vào tham số `config`
      useFactory: (config: ConfigService) =>
        // ← lib trả cấu hình chung: pool 5, timeout, thử lại, autoLoadEntities
        buildTypeOrmModuleOptions(
          // ← mở tủ, lấy DATABASE_URL đã kiểm
          config.getOrThrow<string>('DATABASE_URL'),
        ),
    }),
    // Bảng (entity) KHÔNG khai ở đây: module nào dùng thì TypeOrmModule.forFeature([User]) trong module đó,
    // service dùng @InjectRepository(User).
    TerminusModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
