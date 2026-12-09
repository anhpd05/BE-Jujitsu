import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { formatAgeGroup } from '../categories/category-order';
import { toMatchResponse } from '../matches/matches.utils';
import { DrawJudgesDto, GetAssignmentQueryDto } from './dto/referee-assignment.dto';
import { RefereeAssignmentsService } from './referee-assignments.service';
import type {
  IAssignMatchView,
  IAssignmentView,
} from './types/referee-assignment-views.types';
import { SEAT_ROLES } from './types/referee-assignments.types';

// CMS: phân công trọng tài (xem ghế và bốc thăm tại trận). Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin')
export class RefereeAssignmentsController {
  constructor(private readonly assignments: RefereeAssignmentsService) {}

  // Màn phân công của một ngày (sàn, trận kèm ghế, tổng ghế); giải không có thì 404.
  @AdminRoute('REFEREE_ASSIGNMENTS_VIEW')
  @Get('events/:eventId/referee-assignment')
  async getAssignment(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Query() query: GetAssignmentQueryDto,
  ) {
    return toAssignmentResponse(
      await this.assignments.getAssignment(eventId, query.day),
    );
  }

  // Bốc thăm ba giám định cho một trận rồi ghi luôn bốn ghế; trả người ở J1, J2, J3 và tỉ lệ trúng của từng ứng viên.
  @AdminRoute('REFEREE_ASSIGNMENTS_DRAW')
  @Post('matches/:matchId/referee-draw')
  @HttpCode(200)
  async drawJudges(
    @Param('matchId', ParseDbIdPipe) matchId: number,
    @Body() dto: DrawJudgesDto,
  ) {
    const drawn = await this.assignments.drawAtMatch(matchId, dto.referee_id);
    return {
      match_id: drawn.matchId,
      referee_id: drawn.refereeId,
      judges: drawn.judges,
      chances: drawn.chances.map((item) => ({
        referee_id: item.refereeId,
        chance: item.chance,
      })),
      saved: drawn.saved,
    };
  }
}

// Màn phân công sang response (snake_case); hai góc, giờ, nhãn vòng dùng lại từ response trận của sơ đồ.
function toAssignmentResponse(view: IAssignmentView) {
  return {
    blocked: view.blocked,
    published_at: view.publishedAt,
    days: view.days,
    slots: view.slots.map((slot) => ({
      id: slot.id,
      name: slot.name,
      day: slot.day,
      start_time: slot.startTime,
      end_time: slot.endTime,
      matches: slot.matches.map(toAssignMatchResponse),
    })),
    totals: view.totals,
  };
}

// Một trận trên màn phân công sang response.
function toAssignMatchResponse(item: IAssignMatchView) {
  const base = toMatchResponse(item.view);
  const { category } = item.view.match;
  return {
    id: base.id,
    bout: base.bout,
    time: base.time,
    round_label: base.round_label,
    category_name: base.category_name,
    discipline: category.discipline.name,
    gender: category.gender,
    weight_class: category.weightClass,
    age_group: formatAgeGroup(category.ageMin, category.ageMax),
    status: base.status,
    locked: item.isLocked,
    red: base.red,
    blue: base.blue,
    athlete_club_ids: item.athleteClubIds,
    seats: Object.fromEntries(
      SEAT_ROLES.map((role) => [
        role,
        {
          referee_id: item.seats[role].refereeId,
          source: item.seats[role].source,
        },
      ]),
    ),
  };
}
