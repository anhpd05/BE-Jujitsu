import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Slot } from './entities/slot.entity';

// Sàn theo ngày (slot) và lịch. Hiện chỉ đăng ký entity; service, controller thêm sau. Export TypeOrmModule để feature
// khác inject Repository<Slot>.
@Module({
  imports: [TypeOrmModule.forFeature([Slot])],
  exports: [TypeOrmModule],
})
export class SchedulesModule {}
