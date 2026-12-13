import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { SaveMedalAdjustmentsDto } from './dto/save-medal-adjustments.dto';
import { ResultsService } from './results.service';
import type { IEventResults, IMedalist } from './types/results.types';

// Trang công khai của fan: bục trao giải và tổng sắp của giải đang hiện, không cần đăng nhập.
@Controller('public/events')
export class PublicResultsController {
  constructor(private readonly results: ResultsService) {}

  // Trả kết quả như route admin; giải ẩn hoặc không có thì 404 EVENT_NOT_FOUND.
  @Public()
  @Get(':eventId/results')
  async getResults(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return toResultsResponse(await this.results.getPublicResults(eventId));
  }
}

// CMS của BTC: kết quả chính thức của giải. Quyền RESULTS_LIST (kéo theo EVENTS_LIST, MATCHES_LIST).
@Controller('admin')
export class AdminResultsController {
  constructor(private readonly results: ResultsService) {}

  // Trả bục trao giải từng hạng mục đã đấu xong, bảng tổng sắp theo CLB, hạng mục đội chưa hỗ trợ và hạng mục có WO.
  @AdminRoute('RESULTS_LIST')
  @Get('events/:eventId/results')
  async getResults(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return toResultsResponse(await this.results.getResults(eventId));
  }

  // Điều chỉnh huy chương đã lưu của hạng mục (chỉ dòng khác mặc định).
  @AdminRoute('RESULTS_MEDALS_DETAIL')
  @Get('categories/:id/medals')
  async getMedals(@Param('id', ParseDbIdPipe) id: number) {
    const rows = await this.results.getMedalAdjustments(id);
    return rows.map((r) => ({
      registration_id: r.registrationId,
      eligible: r.eligible,
      btc_points: r.btcPoints,
      decision: r.decision,
    }));
  }

  // Ghi đè điều chỉnh huy chương của hạng mục; bục và tổng sắp tính lại ngay ở lần đọc kết quả sau.
  @AdminRoute('RESULTS_MEDALS_UPDATE')
  @Put('categories/:id/medals')
  async saveMedals(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SaveMedalAdjustmentsDto,
  ) {
    await this.results.saveMedalAdjustments(
      id,
      dto.rows.map((r) => ({
        registrationId: r.registration_id,
        eligible: r.eligible,
        btcPoints: r.btc_points,
        decision: r.decision,
      })),
    );
  }
}

const toMedalistResponse = (m: IMedalist | null) =>
  m && {
    registration_id: m.registrationId,
    name: m.name,
    unit: m.unit,
    unit_id: m.unitId,
    year: m.year,
  };

// Đổi kết quả sang response (snake_case).
export function toResultsResponse(r: IEventResults) {
  return {
    category_count: r.categoryCount,
    podiums: r.podiums.map((p) => ({
      category_id: p.categoryId,
      name: p.name,
      discipline_id: p.disciplineId,
      discipline_name: p.disciplineName,
      gender: p.gender,
      age_group: p.ageGroup,
      round_robin: p.roundRobin,
      gold: toMedalistResponse(p.gold),
      silver: toMedalistResponse(p.silver),
      bronze: p.bronze.map((m) => toMedalistResponse(m)),
    })),
    tally: r.tally.map((t) => ({
      unit_id: t.unitId,
      name: t.name,
      short_name: t.shortName,
      color: t.color,
      gold: t.gold,
      silver: t.silver,
      bronze: t.bronze,
      total: t.total,
    })),
    unsupported: r.unsupported,
    walkovers: r.walkovers.map((w) => ({
      category_id: w.categoryId,
      category: w.category,
      count: w.count,
    })),
  };
}
