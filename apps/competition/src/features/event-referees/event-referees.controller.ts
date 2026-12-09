import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { toRefereeResponse } from '../referees/referees.controller';
import { AddEventRefereesDto } from './dto/add-event-referees.dto';
import { UpdateEventRefereeDto } from './dto/update-event-referee.dto';
import {
  EventRefereesService,
  type IEventRefereeView,
} from './event-referees.service';
import type { IEventRefereeChanges } from './types/event-referees.types';

// CMS: trọng tài của một giải. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/events/:eventId')
export class AdminEventRefereesController {
  constructor(private readonly eventReferees: EventRefereesService) {}

  // Trả trọng tài của giải (thêm trước hiện trước), kèm cảnh báo drift khi hồ sơ gốc đã đổi đơn vị; giải không có thì 404.
  @AdminRoute('EVENT_REFEREES_LIST')
  @Get('referees')
  async listEventReferees(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.eventReferees.listEventReferees(eventId);
    return items.map(toEventRefereeResponse);
  }

  // Trả toàn bộ hồ sơ hệ thống, mỗi hồ sơ kèm in_event = đã có trong giải này; giải không có thì 404.
  @AdminRoute('EVENT_REFEREES_CANDIDATES')
  @Get('referee-candidates')
  async listCandidates(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.eventReferees.listCandidates(eventId);
    return items.map(({ referee, inEvent }) => ({
      ...toRefereeResponse(referee),
      in_event: inEvent,
    }));
  }

  // Thêm hồ sơ vào giải (201): từng hồ sơ xử lý riêng, trả added và failed (mỗi dòng failed có mã lỗi).
  @AdminRoute('EVENT_REFEREES_ADD')
  @Post('referees')
  async addReferees(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: AddEventRefereesDto,
  ) {
    const result = await this.eventReferees.addReferees(
      eventId,
      dto.picks.map((pick) => ({
        refereeId: pick.referee_id,
        isNeutral: pick.is_neutral ?? false,
        note: pick.note ?? '',
      })),
    );
    return {
      added: result.added,
      failed: result.failed.map((row) => ({
        referee_id: row.refereeId,
        name: row.name,
        error: row.error,
      })),
    };
  }
}

// CMS: sửa, gỡ một trọng tài đã nằm trong giải.
@Controller('admin/event-referees')
export class AdminEventRefereeController {
  constructor(private readonly eventReferees: EventRefereesService) {}

  // Sửa bản chụp của giải (không đụng hồ sơ gốc), trả bản sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('EVENT_REFEREES_UPDATE')
  @Patch(':id')
  async updateEventReferee(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateEventRefereeDto,
  ) {
    const changes: IEventRefereeChanges = {};
    if (dto.name !== undefined) changes.fullName = dto.name;
    if (dto.level !== undefined) changes.level = dto.level;
    if (dto.nationality !== undefined) changes.nationality = dto.nationality;
    if (dto.club_id !== undefined) changes.clubId = dto.club_id;
    if (dto.is_neutral !== undefined) changes.isNeutral = dto.is_neutral;
    if (dto.note !== undefined) changes.note = dto.note;
    return toEventRefereeResponse(
      await this.eventReferees.updateEventReferee(id, changes),
    );
  }

  // Lấy đơn vị hiện tại của hồ sơ gốc vào bản chụp, trả bản sau khi đổi (hồ sơ gốc không còn đơn vị thì bản chụp cũng không có).
  @AdminRoute('EVENT_REFEREES_ACCEPT_UNIT')
  @Post(':id/accept-unit')
  @HttpCode(200)
  async acceptClubChange(@Param('id', ParseDbIdPipe) id: number) {
    return toEventRefereeResponse(
      await this.eventReferees.acceptClubChange(id),
    );
  }

  // Gỡ trọng tài khỏi giải (204); không có thì 404 EVENT_REFEREE_NOT_FOUND.
  @AdminRoute('EVENT_REFEREES_REMOVE')
  @Delete(':id')
  @HttpCode(204)
  async removeEventReferee(@Param('id', ParseDbIdPipe) id: number) {
    await this.eventReferees.removeEventReferee(id);
  }
}

// Đổi trọng tài của giải sang response cho admin (snake_case). drift ≠ null khi hồ sơ gốc đã đổi sang đơn vị khác bản chụp.
function toEventRefereeResponse(row: IEventRefereeView) {
  const currentClubId = row.referee?.clubId ?? null;
  const drifted = row.referee != null && currentClubId !== row.clubId;
  return {
    id: row.id,
    referee_id: row.refereeId,
    name: row.fullName,
    level: row.level,
    nationality: row.nationality,
    birth_year: row.birthYear,
    club_id: row.clubId,
    club_name: row.clubName,
    club_short_name: row.clubShortName,
    club_color: row.clubColor,
    is_neutral: row.isNeutral,
    note: row.note,
    created_at: row.createdAt,
    captured_at: row.capturedAt,
    drift: drifted
      ? {
          current_club_id: currentClubId,
          current_club_name: row.referee.club?.name ?? '',
        }
      : null,
  };
}
