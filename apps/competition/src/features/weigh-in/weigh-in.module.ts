import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity';
import { MatchesModule } from '../matches/matches.module';
import { Slot } from '../schedules/entities/slot.entity';
import { WeighIn } from './entities/weigh-in.entity';
import { AdminWeighInController } from './weigh-in.controller';
import { WeighInService } from './weigh-in.service';

// Cân võ sĩ theo ngày thi đấu. Đọc giải, sàn qua Repository; trận và ghi kết quả WO qua MatchesService.
@Module({
  imports: [TypeOrmModule.forFeature([WeighIn, Slot, Event]), MatchesModule],
  controllers: [AdminWeighInController],
  providers: [WeighInService],
})
export class WeighInModule {}
