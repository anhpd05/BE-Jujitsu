import { Module } from '@nestjs/common';
import { AthletesModule } from '../athletes/athletes.module';
import { MatchesModule } from '../matches/matches.module';
import { ContentLinksService } from './content-links.service';

// Kiểm và đọc tên VĐV, trận gắn với nội dung Mongo; videos và announcements dùng chung.
@Module({
  imports: [AthletesModule, MatchesModule],
  providers: [ContentLinksService],
  exports: [ContentLinksService],
})
export class ContentLinksModule {}
