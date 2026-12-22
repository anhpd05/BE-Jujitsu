import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@org/configuration/redis.module';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { AccessTokenGuard, AccessTokenVerifier } from '@org/guards/auth.guard';
import { JwksVerifier } from '@org/guards/jwks.verifier';
import { validateEnv } from '../config/env.validation';
import { AdminRouteCheckModule } from '../core/admin-routes/admin-route-check.module';
import { HealthController } from '../core/health/health.controller';
import { CartModule } from '../features/cart/cart.module';
import { OrdersModule } from '../features/orders/orders.module';
import { PaymentsModule } from '../features/payments/payments.module';
import { ProductsModule } from '../features/products/products.module';
import { TicketsModule } from '../features/tickets/tickets.module';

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
    // Redis redis-commerce: giỏ hàng của fan (REDIS_CLIENT dùng chung cho mọi feature).
    RedisModule,
    // Chạy job theo lịch (@Cron): hủy đơn hết hạn thanh toán.
    ScheduleModule.forRoot(),
    TerminusModule,
    AdminRouteCheckModule,
    // Module tính năng (src/features)
    ProductsModule,
    CartModule,
    OrdersModule,
    TicketsModule,
    PaymentsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard (lib) xin AccessTokenVerifier → đưa JwksVerifier: commerce không giữ khóa, tải khóa công khai của identity qua JWKS.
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
