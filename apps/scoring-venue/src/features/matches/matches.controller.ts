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
import type { IVenueContext } from '../day-package/venue-dto.types';
import { DeskGuard } from '../desk/desk.guard';
import { OpenMatchDto } from './dto/open-match.dto';
import { SwitchEventDto } from './dto/switch-event.dto';
import { MatchesService } from './matches.service';
import { OutboxService } from './outbox.service';
import type {
  IMatchView,
  IOutboxStatus,
  OutboxItem,
} from './types/matches.types';

@Controller()
export class MatchesController {
  constructor(
    private readonly matchesService: MatchesService,
    private readonly outboxService: OutboxService,
  ) {}

  // Bàn trọng tài chính vào chấm trận :id: tạo dữ liệu trận sạch, xếp lệnh open lên cloud; service báo gateway phát
  // `state` cho mọi tab.
  @Post('matches/:id/open')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  open(
    @Param() params: MatchParamsDto,
    @Body() body: OpenMatchDto,
  ): Promise<IMatchView> {
    return this.matchesService.open(params.id, body.openId);
  }

  // Bàn rời sàn khi trận vừa mở chưa duyệt hiệp: venue bỏ trận, xếp lệnh abort lên cloud, ghế giám định chờ trận mở kế.
  @Post('matches/:id/leave')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  leave(@Param() params: MatchParamsDto): Promise<{ matchId: number }> {
    return this.matchesService.leave(params.id);
  }

  // Bàn chọn giải ở màn Chọn sàn ("Tải lịch"): venue kéo lịch mọi ngày của giải từ writer.
  @Post('event')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  switchEvent(@Body() body: SwitchEventDto): Promise<IVenueContext> {
    return this.matchesService.switchEvent(body.eventId);
  }

  // Hàng lệnh chờ lên cloud: số lệnh, lỗi làm dừng hàng (nếu có) và nội dung từng lệnh.
  @Get('outbox')
  async outbox(): Promise<IOutboxStatus & { items: OutboxItem[] }> {
    const [status, items] = await Promise.all([
      this.matchesService.outboxStatus(),
      this.matchesService.outboxItems(),
    ]);
    return { ...status, items };
  }

  // Bàn bấm "Gửi lại" khi hàng bị dừng vì cloud từ chối một lệnh: bỏ lỗi, gửi lại lệnh đầu hàng ngay.
  @Post('outbox/retry')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  retryOutbox(): Promise<IOutboxStatus> {
    return this.outboxService.retry();
  }

  // Bàn bấm "Đã xem" cảnh báo lệnh venue đã tự bỏ (lệnh rời trận cloud không nhận): xóa cảnh báo.
  @Post('outbox/warning/clear')
  @HttpCode(200)
  @UseGuards(DeskGuard)
  clearOutboxWarning(): Promise<IOutboxStatus> {
    return this.outboxService.clearWarning();
  }
}
