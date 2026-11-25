import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from './entities/event.entity';
import {
  AdminEventsController,
  PublicEventsController,
} from './events.controller';
import { EventsService } from './events.service';

// Giải đấu. Export TypeOrmModule để feature categories inject Repository<Event> kiểm giải tồn tại khi tạo hạng mục.
@Module({
  imports: [TypeOrmModule.forFeature([Event])],
  controllers: [PublicEventsController, AdminEventsController],
  providers: [EventsService],
  exports: [TypeOrmModule],
})
export class EventsModule {}
