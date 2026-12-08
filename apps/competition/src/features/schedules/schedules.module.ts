import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module';
import { MatchesModule } from '../matches/matches.module';
import { Slot } from './entities/slot.entity';
import { AdminSchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';

// Lịch thi đấu: sàn theo ngày, bảng xếp sàn nháp, công bố lịch. Đọc giải, trận qua Repository của EventsModule,
// MatchesModule. Export TypeOrmModule để feature khác inject Repository<Slot>.
@Module({
  imports: [TypeOrmModule.forFeature([Slot]), EventsModule, MatchesModule],
  providers: [SchedulesService],
  controllers: [AdminSchedulesController],
  exports: [TypeOrmModule],
})
export class SchedulesModule {}
