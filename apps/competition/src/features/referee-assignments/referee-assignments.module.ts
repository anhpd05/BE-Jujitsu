import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Match } from '../matches/entities/match.entity';
import { MatchesModule } from '../matches/matches.module';
import { AssignmentLoader } from './assignment-loader';
import { MatchSeat } from './entities/match-seat.entity';
import { RefereeAssignmentsController } from './referee-assignments.controller';
import { RefereeAssignmentsService } from './referee-assignments.service';

// Phân công trọng tài: xem ghế từng trận và bốc thăm giám định tại trận. Đọc sàn, trận, trọng tài của giải qua Repository
// của các module kia (MatchesModule cấp MatchesService để dựng trận kèm hai góc).
@Module({
  imports: [TypeOrmModule.forFeature([MatchSeat, Match]), MatchesModule],
  controllers: [RefereeAssignmentsController],
  providers: [AssignmentLoader, RefereeAssignmentsService],
})
export class RefereeAssignmentsModule {}
