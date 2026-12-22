import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AthletesModule } from '../athletes/athletes.module';
import { CategoriesModule } from '../categories/categories.module';
import { EventsModule } from '../events/events.module';
import { MatchesModule } from '../matches/matches.module';
import { UploadsModule } from '../uploads/uploads.module';
import { Registration } from './entities/registration.entity';
import { AdminRegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

// Hồ sơ đăng ký VĐV vào hạng mục. Import module của giải, hạng mục, VĐV, trận (export TypeOrmModule) để đọc, kiểm
// trong transaction; categories, athletes đếm hồ sơ qua quan hệ entity nên không import module này (không vòng).
// Export TypeOrmModule để brackets inject Repository<Registration>.
@Module({
  imports: [
    TypeOrmModule.forFeature([Registration]),
    EventsModule,
    CategoriesModule,
    AthletesModule,
    MatchesModule,
    UploadsModule,
  ],
  controllers: [AdminRegistrationsController],
  providers: [RegistrationsService],
  exports: [TypeOrmModule],
})
export class RegistrationsModule {}
