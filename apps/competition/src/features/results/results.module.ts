import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import { Registration } from '../registrations/entities/registration.entity';
import { MedalAdjustment } from './entities/medal-adjustment.entity';
import {
  AdminResultsController,
  PublicResultsController,
} from './results.controller';
import { ResultsService } from './results.service';

// Kết quả chính thức của giải cho CMS và điều chỉnh huy chương của BTC (bảng riêng medal_adjustments). Đăng ký lại
// Repository của các entity cần đọc thay vì import module nghiệp vụ khác.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Event,
      Category,
      Match,
      Registration,
      MedalAdjustment,
    ]),
  ],
  controllers: [AdminResultsController, PublicResultsController],
  providers: [ResultsService],
  exports: [ResultsService],
})
export class ResultsModule {}
