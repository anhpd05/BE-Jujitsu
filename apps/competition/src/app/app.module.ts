import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PushModule } from '@org/configuration/push.module';
import { buildTypeOrmModuleOptions } from '@org/configuration/typeorm.options';
import { AccessTokenGuard, AccessTokenVerifier } from '@org/guards/auth.guard';
import { JwksVerifier } from '@org/guards/jwks.verifier';
import { MONGO_SERVER_SELECTION_TIMEOUT_MS } from '../common/constants';
import { validateEnv } from '../config/env.validation';
import { AdminRouteCheckModule } from '../core/admin-routes/admin-route-check.module';
import { HealthController } from '../core/health/health.controller';
import { AnnouncementsModule } from '../features/announcements/announcements.module';
import { AthletesModule } from '../features/athletes/athletes.module';
import { BannersModule } from '../features/banners/banners.module';
import { BracketsModule } from '../features/brackets/brackets.module';
import { CategoriesModule } from '../features/categories/categories.module';
import { ClubsModule } from '../features/clubs/clubs.module';
import { DisciplinesModule } from '../features/disciplines/disciplines.module';
import { EventRefereesModule } from '../features/event-referees/event-referees.module';
import { RefereeAssignmentsModule } from '../features/referee-assignments/referee-assignments.module';
import { EventsModule } from '../features/events/events.module';
import { MatchesModule } from '../features/matches/matches.module';
import { ResultsModule } from '../features/results/results.module';
import { RegistrationsModule } from '../features/registrations/registrations.module';
import { SchedulesModule } from '../features/schedules/schedules.module';
import { RefereesModule } from '../features/referees/referees.module';
import { AthleteProfilesModule } from '../features/athlete-profiles/athlete-profiles.module';
import { HomeModule } from '../features/home/home.module';
import { ProModule } from '../features/pro/pro.module';
import { UploadsModule } from '../features/uploads/uploads.module';
import { VideosModule } from '../features/videos/videos.module';
import { WeighInModule } from '../features/weigh-in/weigh-in.module';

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
    // Mongo competition_content_db: nội dung của competition (video, thông báo của giải...).
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      // Quá 10 giây chưa chọn được server Mongo thì báo lỗi, không treo request.
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGO_URL'),
        serverSelectionTimeoutMS: MONGO_SERVER_SELECTION_TIMEOUT_MS,
      }),
    }),
    TerminusModule,
    AdminRouteCheckModule,
    // Gửi thông báo đẩy (FCM); PUSH_ENABLED=false thì chỉ ghi log.
    PushModule,
    // Module tính năng (src/features)
    ClubsModule,
    AthletesModule,
    DisciplinesModule,
    EventsModule,
    CategoriesModule,
    MatchesModule,
    BracketsModule,
    ResultsModule,
    SchedulesModule,
    RegistrationsModule,
    RefereesModule,
    EventRefereesModule,
    RefereeAssignmentsModule,
    VideosModule,
    BannersModule,
    UploadsModule,
    ProModule,
    AthleteProfilesModule,
    HomeModule,
    AnnouncementsModule,
    WeighInModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard (lib) xin AccessTokenVerifier → đưa JwksVerifier: competition không giữ khóa, tải khóa công khai của identity qua JWKS.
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
