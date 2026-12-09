import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MatchesService } from './matches.service';
import { MatchScore, MatchScoreSchema } from './schemas/match-score.schema';

// Phiếu đã duyệt từng hiệp và kết quả trận, lưu ở Mongo scoring_db. Phase sau thêm controller và client competition.
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchScore.name, schema: MatchScoreSchema },
    ]),
  ],
  providers: [MatchesService],
  exports: [MatchesService],
})
export class MatchesModule {}
