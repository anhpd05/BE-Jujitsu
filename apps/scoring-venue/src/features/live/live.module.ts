import { Module } from '@nestjs/common';
import { DayPackageModule } from '../day-package/day-package.module';
import { DeskModule } from '../desk/desk.module';
import { LiveController } from './live.controller';
import { LiveGateway } from './live.gateway';
import { LiveService } from './live.service';

// Trận đang chấm trên laptop: mở trận, snapshot trong Redis, socket phát `state` cho mọi tab.
@Module({
  imports: [DayPackageModule, DeskModule],
  controllers: [LiveController],
  providers: [LiveService, LiveGateway],
  exports: [LiveService],
})
export class LiveModule {}
