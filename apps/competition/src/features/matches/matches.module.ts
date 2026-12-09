import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Match } from './entities/match.entity';
import { MatchesConsumer } from './matches.consumer';
import { AdminMatchesController } from './matches.controller';
import { MatchesService } from './matches.service';
import { MatchesTcpController } from './matches.tcp.controller';

// Trận của sơ đồ: danh sách, chi tiết, ghi kết quả; nhận lệnh bắt đầu / hủy bắt đầu trận từ scoring qua TCP (S1) và
// kết quả trận từ scoring qua RabbitMQ (E1).
// Không import module nghiệp vụ nào (hạng mục, hồ sơ, sàn đọc qua quan hệ của Match; khóa giải qua manager). Export
// TypeOrmModule để registrations, brackets, schedules inject Repository<Match>, export MatchesService để brackets dựng
// response trận.
@Module({
  imports: [TypeOrmModule.forFeature([Match])],
  controllers: [AdminMatchesController, MatchesTcpController, MatchesConsumer],
  providers: [MatchesService],
  exports: [TypeOrmModule, MatchesService],
})
export class MatchesModule {}
