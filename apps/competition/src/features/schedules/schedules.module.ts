import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompetitionDay } from './entities/competition-day.entity';
import { Mat } from './entities/mat.entity';

// Ngày thi đấu, sàn và lịch. Hiện chỉ đăng ký entity; service, controller thêm sau. Export TypeOrmModule để feature
// khác inject Repository<CompetitionDay>, Repository<Mat>.
@Module({
  imports: [TypeOrmModule.forFeature([CompetitionDay, Mat])],
  exports: [TypeOrmModule],
})
export class SchedulesModule {}
