import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { MatchParamsDto } from '../day-package/dto/match-params.dto';
import { DeskGuard } from '../desk/desk.guard';
import { OpenMatchDto } from './dto/open-match.dto';
import type { ILiveView, OutboxItem } from './live-state';
import { type IOutboxStatus, LiveService } from './live.service';

@Controller()
export class LiveController {
  constructor(private readonly liveService: LiveService) {}

  // Bàn trọng tài chính vào chấm trận :id: tạo dữ liệu trận sạch, xếp lệnh open lên cloud; service báo gateway phát
  // `state` cho mọi tab.
  @Post('matches/:id/open')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  open(
    @Param() params: MatchParamsDto,
    @Body() body: OpenMatchDto,
  ): Promise<ILiveView> {
    return this.liveService.open(params.id, body.openId);
  }

  // Hàng lệnh chờ lên cloud: số lệnh, lỗi làm dừng hàng (nếu có) và nội dung từng lệnh.
  @Get('outbox')
  async outbox(): Promise<IOutboxStatus & { items: OutboxItem[] }> {
    const [status, items] = await Promise.all([
      this.liveService.outboxStatus(),
      this.liveService.outboxItems(),
    ]);
    return { ...status, items };
  }
}
