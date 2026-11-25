import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminDisciplinesController } from './disciplines.controller';
import { DisciplinesService } from './disciplines.service';
import { Discipline } from './entities/discipline.entity';

// Loại hình thi đấu. Export TypeOrmModule để feature categories inject Repository<Discipline> kiểm loại hình khi tạo hạng mục.
@Module({
  imports: [TypeOrmModule.forFeature([Discipline])],
  controllers: [AdminDisciplinesController],
  providers: [DisciplinesService],
  exports: [TypeOrmModule],
})
export class DisciplinesModule {}
