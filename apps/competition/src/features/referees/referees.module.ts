import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClubsModule } from '../clubs/clubs.module';
import { EventReferee } from '../event-referees/entities/event-referee.entity';
import { Referee } from './entities/referee.entity';
import { AdminRefereesController } from './referees.controller';
import { RefereesService } from './referees.service';

// Hồ sơ trọng tài của hệ thống. Export TypeOrmModule để feature event-referees inject Repository<Referee> khi thêm trọng
// tài vào giải; ClubsModule cấp Repository<Club> kiểm CLB tồn tại; EventReferee để kiểm hồ sơ còn nằm trong giải không.
@Module({
  imports: [TypeOrmModule.forFeature([Referee, EventReferee]), ClubsModule],
  controllers: [AdminRefereesController],
  providers: [RefereesService],
  exports: [TypeOrmModule],
})
export class RefereesModule {}
