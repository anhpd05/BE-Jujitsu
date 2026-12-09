import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { PublishScheduleDto } from './dto/publish-schedule.dto';
import { SaveScheduleDto } from './dto/save-schedule.dto';
import { SchedulesService } from './schedules.service';
import type { IScheduleView } from './types/schedules.types';

// Trang công khai của fan: lịch đã công bố của giải đang hiện, không cần đăng nhập.
@Controller('public/events')
export class PublicSchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  // Trả lịch đã công bố (ngày → sàn → trận) của giải đang hiện; giải ẩn hoặc không có thì 404 EVENT_NOT_FOUND.
  @Public()
  @Get(':eventId/schedule')
  async getSchedule(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return this.schedules.getPublicSchedule(eventId);
  }
}

// CMS của BTC: bảng xếp sàn (ngày, sàn, hàng chờ nháp), lưu, công bố lịch. Quyền của từng route nằm trong danh mục
// @org/contracts/permissions.
@Controller('admin')
export class AdminSchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  // Trả bảng xếp sàn: ngày, sàn kèm hàng chờ nháp, lúc công bố gần nhất; giải không có thì 404.
  @AdminRoute('SCHEDULES_DETAIL')
  @Get('events/:eventId/schedule')
  async getSchedule(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return toScheduleResponse(await this.schedules.getSchedule(eventId));
  }

  // Lưu bảng xếp sàn nháp (khán giả chưa thấy), trả bảng đã lưu kèm cảnh báo.
  @AdminRoute('SCHEDULES_UPDATE')
  @Put('events/:eventId/schedule')
  async saveSchedule(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: SaveScheduleDto,
  ) {
    const { schedule, warnings } = await this.schedules.saveSchedule(
      eventId,
      dto,
    );
    return { ...toScheduleResponse(schedule), warnings };
  }

  // Lưu bảng rồi công bố một ngày hoặc cả giải, đánh lại số trận; trả { ok, written, renumbered, warnings }.
  @AdminRoute('SCHEDULES_PUBLISH')
  @Post('events/:eventId/schedule/publish')
  @HttpCode(200)
  async publishSchedule(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: PublishScheduleDto,
  ) {
    return this.schedules.publishSchedule(eventId, dto);
  }

  // Trả các ngày thi đấu [{ day, date }] của giải; giải không có thì 404.
  @AdminRoute('SCHEDULES_DAYS')
  @Get('events/:eventId/days')
  async listDays(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return this.schedules.listDays(eventId);
  }
}

// Đổi bảng xếp sàn sang response (snake_case); giờ bắt đầu cắt còn HH:MM.
function toScheduleResponse(view: IScheduleView) {
  return {
    days: view.days,
    slots: view.slots.map(({ slot, queue }) => ({
      id: slot.id,
      name: slot.name,
      day: slot.dayNumber,
      start_time: slot.startTime.slice(0, 5),
      match_minutes: slot.matchMinutes,
      rest_minutes: slot.restMinutes,
      delay_minutes: slot.delayMinutes,
      max_matches: slot.maxMatches,
      display_order: slot.displayOrder,
      queue,
    })),
    published_at: view.publishedAt,
  };
}
