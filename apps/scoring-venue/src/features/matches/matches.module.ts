import { Module } from '@nestjs/common';
import { DayPackageModule } from '../day-package/day-package.module';
import { DeskModule } from '../desk/desk.module';
import { JudgesController } from './judges.controller';
import { JudgesService } from './judges.service';
import { MatchesController } from './matches.controller';
import { MatchesGateway } from './matches.gateway';
import { MatchesService } from './matches.service';
import { OutboxService } from './outbox.service';
import { ScoresService } from './scores.service';
import { TimersService } from './timers.service';

// Trận đang chấm trên laptop: mở trận, đồng hồ hiệp, ghép ghế giám định, phiếu điểm; socket phát `state` cho mọi tab;
// lệnh lên cloud gửi dần lên writer khi OUTBOX_SEND=on.
@Module({
  imports: [DayPackageModule, DeskModule],
  controllers: [MatchesController, JudgesController],
  providers: [
    MatchesService,
    TimersService,
    JudgesService,
    ScoresService,
    MatchesGateway,
    OutboxService,
  ],
})
export class MatchesModule {}
