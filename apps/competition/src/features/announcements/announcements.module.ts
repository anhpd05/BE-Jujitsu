import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ContentLinksModule } from '../content-links/content-links.module';
import { EventsModule } from '../events/events.module';
import {
  AdminAnnouncementsController,
  AdminEventAnnouncementsController,
  PublicAnnouncementsController,
} from './announcements.controller';
import { AnnouncementsService } from './announcements.service';
import {
  Announcement,
  AnnouncementSchema,
} from './schemas/announcement.schema';

// Thông báo của giải, lưu ở Mongo competition_content_db. EventsModule export Repository<Event> (Postgres) để kiểm giải
// tồn tại và còn công khai. PushSender lấy từ PushModule (@Global, import ở app.module).
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Announcement.name, schema: AnnouncementSchema },
    ]),
    EventsModule,
    ContentLinksModule,
  ],
  controllers: [
    PublicAnnouncementsController,
    AdminEventAnnouncementsController,
    AdminAnnouncementsController,
  ],
  providers: [AnnouncementsService],
})
export class AnnouncementsModule {}
