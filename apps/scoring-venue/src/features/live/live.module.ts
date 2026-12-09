import { Module } from '@nestjs/common';
import { DayPackageModule } from '../day-package/day-package.module';
import { DeskModule } from '../desk/desk.module';
import { LiveController } from './live.controller';
import { LiveGateway } from './live.gateway';
import { JudgeService } from './judge.service';
import { LiveService } from './live.service';
import { PinsController } from './pins.controller';

// Trận đang chấm trên laptop: mở trận, đồng hồ, ghép ghế giám định, phiếu điểm; socket phát `state` cho mọi tab.
@Module({
  imports: [DayPackageModule, DeskModule],
  controllers: [LiveController, PinsController],
  providers: [LiveService, JudgeService, LiveGateway],
  exports: [LiveService],
})
export class LiveModule {}
