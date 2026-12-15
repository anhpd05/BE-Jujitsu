import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Announcement,
  AnnouncementSchema,
} from '../announcements/schemas/announcement.schema';
import { AthleteProfilesModule } from '../athlete-profiles/athlete-profiles.module';
import { EventsModule } from '../events/events.module';
import { RegistrationsModule } from '../registrations/registrations.module';
import { ResultsModule } from '../results/results.module';
import { Video, VideoSchema } from '../videos/schemas/video.schema';
import { PublicHomeController } from './home.controller';
import { HomeService } from './home.service';

// Trang chủ app: chỉ đọc, gom dữ liệu từ giải, kết quả, hồ sơ VĐV, video, thông báo. Model Mongo Video, Announcement
// đăng ký lại (cùng collection) giống athlete-profiles, để không phải import module nghiệp vụ videos/announcements.
@Module({
  imports: [
    EventsModule,
    RegistrationsModule,
    ResultsModule,
    AthleteProfilesModule,
    MongooseModule.forFeature([
      { name: Video.name, schema: VideoSchema },
      { name: Announcement.name, schema: AnnouncementSchema },
    ]),
  ],
  controllers: [PublicHomeController],
  providers: [HomeService],
})
export class HomeModule {}
