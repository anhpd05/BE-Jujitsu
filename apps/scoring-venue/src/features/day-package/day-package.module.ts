import { Module } from '@nestjs/common';
import { DayPackageStore } from './day-package.store';
import { MatsController } from './mats.controller';

// Gói ngày của laptop sân: nạp file vào Redis lúc khởi động, trả thẻ sàn và trận cho FE.
@Module({
  controllers: [MatsController],
  providers: [DayPackageStore],
  exports: [DayPackageStore],
})
export class DayPackageModule {}
