import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProBout } from './entities/pro-bout.entity';
import { ProEvent } from './entities/pro-event.entity';
import { ProFighter } from './entities/pro-fighter.entity';
import { ProLeague } from './entities/pro-league.entity';
import { ProRankRow } from './entities/pro-rank-row.entity';
import { ProRankTable } from './entities/pro-rank-table.entity';
import { AdminProEventsController } from './pro-events.controller';
import { ProEventsService } from './pro-events.service';
import { AdminProFightersController } from './pro-fighters.controller';
import { ProFightersService } from './pro-fighters.service';
import { AdminProLeaguesController } from './pro-leagues.controller';
import { ProLeaguesService } from './pro-leagues.service';
import { AdminProRankingsController } from './pro-rankings.controller';
import { ProRankingsService } from './pro-rankings.service';

// Nhánh PRO của CMS: hệ thống giải, võ sĩ PRO, event PRO + thẻ đấu, bảng xếp hạng. Chỉ có route admin.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProLeague,
      ProFighter,
      ProEvent,
      ProBout,
      ProRankTable,
      ProRankRow,
    ]),
  ],
  controllers: [
    AdminProLeaguesController,
    AdminProFightersController,
    AdminProEventsController,
    AdminProRankingsController,
  ],
  providers: [
    ProLeaguesService,
    ProFightersService,
    ProEventsService,
    ProRankingsService,
  ],
  exports: [TypeOrmModule],
})
export class ProModule {}
