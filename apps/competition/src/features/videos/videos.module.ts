import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ContentLinksModule } from '../content-links/content-links.module';
import { EventsModule } from '../events/events.module';
import { VideoSchema, Video } from './schemas/video.schema';
import {
  AdminVideosController,
  PublicVideosController,
} from './videos.controller';
import { VideosService } from './videos.service';
import { YoutubeMetadataService } from './youtube-metadata.service';

// Video YouTube của BTC, lưu ở Mongo competition_content_db. EventsModule cấp Repository<Event>, ContentLinksModule
// kiểm VĐV, trận được gắn kèm (Postgres).
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Video.name, schema: VideoSchema }]),
    EventsModule,
    ContentLinksModule,
  ],
  controllers: [PublicVideosController, AdminVideosController],
  providers: [VideosService, YoutubeMetadataService],
})
export class VideosModule {}
