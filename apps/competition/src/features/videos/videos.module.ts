import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AthletesModule } from '../athletes/athletes.module';
import { EventsModule } from '../events/events.module';
import { VideoSchema, Video } from './schemas/video.schema';
import {
  AdminVideosController,
  PublicVideosController,
} from './videos.controller';
import { VideosService } from './videos.service';
import { YoutubeMetadataService } from './youtube-metadata.service';

// Video YouTube của BTC, lưu ở Mongo competition_content_db. EventsModule, AthletesModule cấp Repository<Event>,
// Repository<Athlete> (Postgres) để kiểm giải, VĐV được gắn kèm có tồn tại.
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Video.name, schema: VideoSchema }]),
    EventsModule,
    AthletesModule,
  ],
  controllers: [PublicVideosController, AdminVideosController],
  providers: [VideosService, YoutubeMetadataService],
})
export class VideosModule {}
