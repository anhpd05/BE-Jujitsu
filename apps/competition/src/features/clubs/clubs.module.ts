import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminClubsController } from './clubs.controller';
import { ClubsService } from './clubs.service';
import { Club } from './entities/club.entity';

// CLB của VĐV. Export TypeOrmModule để feature athletes inject Repository<Club> kiểm CLB tồn tại trước khi thêm VĐV.
@Module({
  imports: [TypeOrmModule.forFeature([Club])],
  controllers: [AdminClubsController],
  providers: [ClubsService],
  exports: [TypeOrmModule],
})
export class ClubsModule {}
