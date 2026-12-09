import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClubsModule } from '../clubs/clubs.module';
import { EventsModule } from '../events/events.module';
import { RefereesModule } from '../referees/referees.module';
import {
  AdminEventRefereeController,
  AdminEventRefereesController,
} from './event-referees.controller';
import { EventRefereesService } from './event-referees.service';
import { EventReferee } from './entities/event-referee.entity';

// Trọng tài của từng giải (bản chụp hồ sơ lúc thêm). EventsModule, ClubsModule, RefereesModule cấp Repository<Event>,
// Repository<Club>, Repository<Referee>.
@Module({
  imports: [
    TypeOrmModule.forFeature([EventReferee]),
    EventsModule,
    ClubsModule,
    RefereesModule,
  ],
  controllers: [AdminEventRefereesController, AdminEventRefereeController],
  providers: [EventRefereesService],
})
export class EventRefereesModule {}
