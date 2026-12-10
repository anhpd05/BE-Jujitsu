import { Module } from '@nestjs/common';
import { DeskController } from './desk.controller';
import { DeskGuard } from './desk.guard';
import { DeskService } from './desk.service';

// Mã bàn trọng tài chính: đăng nhập bàn và guard cho route chỉ bàn gọi được.
@Module({
  controllers: [DeskController],
  providers: [DeskService, DeskGuard],
  exports: [DeskService, DeskGuard],
})
export class DeskModule {}
