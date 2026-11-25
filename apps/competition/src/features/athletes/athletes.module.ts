import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClubsModule } from '../clubs/clubs.module';
import { AdminAthletesController } from './athletes.controller';
import { AthletesService } from './athletes.service';
import { Athlete } from './entities/athlete.entity';

// Hồ sơ gốc VĐV do BTC quản lý; import ClubsModule (export TypeOrmModule) để inject Repository<Club> kiểm CLB khi thêm VĐV.
@Module({
  imports: [TypeOrmModule.forFeature([Athlete]), ClubsModule],
  controllers: [AdminAthletesController],
  providers: [AthletesService],
  exports: [TypeOrmModule],
})
export class AthletesModule {}
