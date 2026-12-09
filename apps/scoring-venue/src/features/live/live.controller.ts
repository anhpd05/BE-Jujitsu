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
import type { ILiveSnapshot, OutboxItem } from './live-state';
import { LiveGateway } from './live.gateway';
import { type IOutboxStatus, LiveService } from './live.service';

@Controller()
export class LiveController {
  constructor(
    private readonly liveService: LiveService,
    private readonly liveGateway: LiveGateway,
  ) {}

  // Bàn trọng tài chính vào chấm trận :id: tạo snapshot sạch, xếp lệnh open lên cloud, phát `state` cho mọi tab.
  @Post('matches/:id/open')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  async open(
    @Param() params: MatchParamsDto,
    @Body() body: OpenMatchDto,
  ): Promise<ILiveSnapshot> {
    const state = await this.liveService.open(params.id, body.openId);
    await this.liveGateway.broadcast();
    return state;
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
