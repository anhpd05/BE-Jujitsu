import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClubsModule } from '../clubs/clubs.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AdminAthletesController } from './athletes.controller';
import { AthletesService } from './athletes.service';
import { Athlete } from './entities/athlete.entity';

// Hồ sơ gốc VĐV do BTC quản lý; import ClubsModule (export TypeOrmModule) để inject Repository<Club> kiểm CLB khi thêm VĐV,
// UploadsModule để cấp link xem ảnh CCCD riêng tư.
@Module({
  imports: [TypeOrmModule.forFeature([Athlete]), ClubsModule, UploadsModule],
  controllers: [AdminAthletesController],
  providers: [AthletesService],
  exports: [TypeOrmModule],
})
export class AthletesModule {}
