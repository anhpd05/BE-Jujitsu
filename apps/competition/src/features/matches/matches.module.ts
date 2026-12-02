import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Match } from './entities/match.entity';

// Trận của sơ đồ. Hiện chỉ đăng ký entity; service, controller thêm sau. Export TypeOrmModule để registrations,
// brackets, schedules inject Repository<Match>.
@Module({
  imports: [TypeOrmModule.forFeature([Match])],
  exports: [TypeOrmModule],
})
export class MatchesModule {}
