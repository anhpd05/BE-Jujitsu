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
import { SaveProLeagueDto } from './dto/save-pro-league.dto';
import { ProLeaguesService } from './pro-leagues.service';
import type { IProLeagueWithEvents } from './types/pro.types';

// CMS quản lý hệ thống giải (league) của nhánh PRO.
@Controller('admin/pro/leagues')
export class AdminProLeaguesController {
  constructor(private readonly leagues: ProLeaguesService) {}

  // Trả mọi league kèm `events` = số event đã tổ chức trước hệ thống + event PRO đang có.
  @AdminRoute('PRO_LEAGUES_LIST')
  @Get()
  async listLeagues() {
    return (await this.leagues.listLeagues()).map(toLeagueResponse);
  }

  // Thêm league, trả { id } (201).
  @AdminRoute('PRO_LEAGUES_CREATE')
  @Post()
  async createLeague(@Body() dto: SaveProLeagueDto) {
    return { id: await this.leagues.createLeague(dto) };
  }

  // Sửa đủ trường của league (204); không có thì 404.
  @AdminRoute('PRO_LEAGUES_UPDATE')
  @Patch(':id')
  @HttpCode(204)
  async updateLeague(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SaveProLeagueDto,
  ) {
    await this.leagues.updateLeague(id, dto);
  }

  // Xóa mềm league (204); còn event PRO thì 409 LEAGUE_IN_USE.
  @AdminRoute('PRO_LEAGUES_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteLeague(@Param('id', ParseDbIdPipe) id: number) {
    await this.leagues.deleteLeague(id);
  }
}

// Đổi league sang response (snake_case).
function toLeagueResponse({ league, liveEvents }: IProLeagueWithEvents) {
  return {
    id: league.id,
    name: league.name,
    kind: league.kind,
    season: league.season,
    is_active: league.isActive,
    events: league.archivedEvents + liveEvents,
  };
}
