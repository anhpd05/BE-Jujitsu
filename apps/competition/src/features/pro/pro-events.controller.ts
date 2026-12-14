import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { AddProBoutDto } from './dto/add-pro-bout.dto';
import { MoveProBoutDto } from './dto/move-pro-bout.dto';
import { SaveProEventDto } from './dto/save-pro-event.dto';
import { SetProBoutResultDto } from './dto/set-pro-bout-result.dto';
import type { ProBout } from './entities/pro-bout.entity';
import type { ProEvent } from './entities/pro-event.entity';
import { toVnLocal } from '../../common/utils';
import { ProEventsService } from './pro-events.service';

// CMS quản lý event PRO và thẻ đấu.
@Controller('admin/pro/events')
export class AdminProEventsController {
  constructor(private readonly events: ProEventsService) {}

  // Trả mọi event (bắt đầu muộn nhất trước) kèm tên league và thẻ đấu theo thứ tự.
  @AdminRoute('PRO_EVENTS_LIST')
  @Get()
  async listEvents() {
    return (await this.events.listEvents()).map(toEventResponse);
  }

  // Thêm event, trả { id } (201); league không có thì 404.
  @AdminRoute('PRO_EVENTS_CREATE')
  @Post()
  async createEvent(@Body() dto: SaveProEventDto) {
    return { id: await this.events.createEvent(dto) };
  }

  // Sửa đủ trường của event (204).
  @AdminRoute('PRO_EVENTS_UPDATE')
  @Patch(':id')
  @HttpCode(204)
  async updateEvent(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SaveProEventDto,
  ) {
    await this.events.updateEvent(id, dto);
  }

  // Xóa mềm event cùng thẻ đấu (204); đã có kết quả trận thì 409 EVENT_HAS_RESULTS.
  @AdminRoute('PRO_EVENTS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteEvent(@Param('id', ParseDbIdPipe) id: number) {
    await this.events.deleteEvent(id);
  }

  // Thêm trận vào thẻ đấu (204).
  @AdminRoute('PRO_BOUTS_CREATE')
  @Post(':id/bouts')
  @HttpCode(204)
  async addBout(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: AddProBoutDto,
  ) {
    await this.events.addBout(id, dto);
  }

  // Gỡ trận khỏi thẻ đấu (204); đã có kết quả thì 409 BOUT_HAS_RESULT.
  @AdminRoute('PRO_BOUTS_DELETE')
  @Delete(':id/bouts/:boutId')
  @HttpCode(204)
  async deleteBout(
    @Param('id', ParseDbIdPipe) id: number,
    @Param('boutId', ParseDbIdPipe) boutId: number,
  ) {
    await this.events.deleteBout(id, boutId);
  }

  // Đổi chỗ trận với trận kề (204).
  @AdminRoute('PRO_BOUTS_MOVE')
  @Post(':id/bouts/:boutId/move')
  @HttpCode(204)
  async moveBout(
    @Param('id', ParseDbIdPipe) id: number,
    @Param('boutId', ParseDbIdPipe) boutId: number,
    @Body() dto: MoveProBoutDto,
  ) {
    await this.events.moveBout(id, boutId, dto.dir);
  }

  // Ghi hoặc xóa kết quả trận (204); thành tích võ sĩ tự đổi theo.
  @AdminRoute('PRO_BOUTS_RESULT')
  @Put(':id/bouts/:boutId/result')
  @HttpCode(204)
  async setBoutResult(
    @Param('id', ParseDbIdPipe) id: number,
    @Param('boutId', ParseDbIdPipe) boutId: number,
    @Body() dto: SetProBoutResultDto,
  ) {
    await this.events.setBoutResult(id, boutId, dto);
  }
}

// Đổi event sang response (snake_case); `start` là giờ VN "YYYY-MM-DDTHH:mm".
function toEventResponse(event: ProEvent) {
  return {
    id: event.id,
    name: event.name,
    league_id: event.leagueId,
    league_name: event.league.name,
    start: toVnLocal(event.startAt),
    venue: event.venue,
    poster_url: event.posterUrl,
    status: event.status,
    bouts: event.bouts.map(toBoutResponse),
  };
}

// Đổi một trận sang response; `division` lấy theo võ sĩ góc đỏ.
function toBoutResponse(bout: ProBout) {
  return {
    id: bout.id,
    order: bout.cardOrder,
    red_fighter_id: bout.redFighterId,
    blue_fighter_id: bout.blueFighterId,
    red_name: bout.redFighter.fullName,
    blue_name: bout.blueFighter.fullName,
    division: bout.redFighter.division,
    main_event: bout.isMainEvent,
    result:
      bout.winner && bout.method
        ? { winner: bout.winner, method: bout.method }
        : null,
  };
}
