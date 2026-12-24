import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module';
import { MatchesModule } from '../matches/matches.module';
import { Slot } from './entities/slot.entity';
import {
  AdminSchedulesController,
  PublicSchedulesController,
} from './schedules.controller';
import { SchedulesService } from './schedules.service';
import { SchedulesTcpController } from './schedules.tcp.controller';

// Lịch thi đấu: sàn theo ngày, bảng xếp sàn nháp, công bố lịch; lịch công khai cho fan; gói dữ liệu một ngày và kiểm trận công khai cho scoring qua TCP. Đọc giải, trận
// qua Repository của EventsModule, MatchesModule (MatchesService dựng trận của gói ngày). Export TypeOrmModule để feature
// khác inject Repository<Slot>.
@Module({
  imports: [TypeOrmModule.forFeature([Slot]), EventsModule, MatchesModule],
  providers: [SchedulesService],
  controllers: [
    AdminSchedulesController,
    PublicSchedulesController,
    SchedulesTcpController,
  ],
  exports: [TypeOrmModule],
})
export class SchedulesModule {}
