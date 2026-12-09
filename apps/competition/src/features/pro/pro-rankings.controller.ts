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
import { PRO_POINT_FACTOR_NOTE, PRO_POINT_RULES } from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { AddProRankRowDto } from './dto/add-pro-rank-row.dto';
import { CreateProRankTableDto } from './dto/create-pro-rank-table.dto';
import { PublishProRankTableDto } from './dto/publish-pro-rank-table.dto';
import { SetProRankPointsDto } from './dto/set-pro-rank-points.dto';
import type { ProRankTable } from './entities/pro-rank-table.entity';
import { toVnLocal } from './pro-events.service';
import { ProRankingsService } from './pro-rankings.service';

// CMS quản lý bảng xếp hạng PRO và luật điểm.
@Controller('admin/pro')
export class AdminProRankingsController {
  constructor(private readonly rankings: ProRankingsService) {}

  // Trả mọi bảng xếp hạng kèm các dòng theo thứ tự hiển thị.
  @AdminRoute('PRO_RANKINGS_LIST')
  @Get('rankings')
  async listTables() {
    return (await this.rankings.listTables()).map(toTableResponse);
  }

  // Tạo bảng rỗng, trả { id } (201); mã trùng thì 409 RANK_TABLE_CODE_EXISTS.
  @AdminRoute('PRO_RANKINGS_CREATE')
  @Post('rankings')
  async createTable(@Body() dto: CreateProRankTableDto) {
    return { id: await this.rankings.createTable(dto) };
  }

  // Trả bảng luật điểm hiển thị ở CMS.
  @AdminRoute('PRO_POINT_RULES_VIEW')
  @Get('point-rules')
  getPointRules() {
    return { rules: PRO_POINT_RULES, factor_note: PRO_POINT_FACTOR_NOTE };
  }

  // Cộng điểm các trận chưa tính rồi sắp lại; trả { counted } = số trận vừa tính.
  @AdminRoute('PRO_RANKINGS_RECALCULATE')
  @Post('rankings/:id/recalculate')
  @HttpCode(200)
  recalculate(@Param('id', ParseDbIdPipe) id: number) {
    return this.rankings.recalculate(id);
  }

  // Công khai hoặc gỡ công khai bảng (204).
  @AdminRoute('PRO_RANKINGS_PUBLISH')
  @Post('rankings/:id/publish')
  @HttpCode(204)
  async publish(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: PublishProRankTableDto,
  ) {
    await this.rankings.publish(id, dto.published);
  }

  // Đặt tay điểm một dòng (204).
  @AdminRoute('PRO_RANKINGS_POINTS')
  @Patch('rankings/:id/rows/:rowId')
  @HttpCode(204)
  async setPoints(
    @Param('id', ParseDbIdPipe) id: number,
    @Param('rowId', ParseDbIdPipe) rowId: number,
    @Body() dto: SetProRankPointsDto,
  ) {
    await this.rankings.setPoints(id, rowId, dto.points);
  }

  // Thêm võ sĩ vào cuối bảng (204); đã có thì 409 ROW_EXISTS.
  @AdminRoute('PRO_RANKINGS_ADD_ROW')
  @Post('rankings/:id/rows')
  @HttpCode(204)
  async addRow(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: AddProRankRowDto,
  ) {
    await this.rankings.addRow(id, dto.fighter_id);
  }

  // Gỡ một dòng khỏi bảng (204).
  @AdminRoute('PRO_RANKINGS_REMOVE_ROW')
  @Delete('rankings/:id/rows/:rowId')
  @HttpCode(204)
  async removeRow(
    @Param('id', ParseDbIdPipe) id: number,
    @Param('rowId', ParseDbIdPipe) rowId: number,
  ) {
    await this.rankings.removeRow(id, rowId);
  }
}

// Đổi bảng sang response (snake_case); `updated` là "dd/MM" giờ VN của lần đổi điểm gần nhất, "—" khi chưa có.
function toTableResponse(table: ProRankTable) {
  const ranked = table.rankedAt ? toVnLocal(table.rankedAt) : null;
  return {
    id: table.id,
    code: table.code,
    label: table.label,
    updated: ranked ? `${ranked.slice(8, 10)}/${ranked.slice(5, 7)}` : '—',
    published_at: table.publishedAt,
    rows: table.rows.map((row) => ({
      id: row.id,
      fighter_id: row.fighterId,
      name: row.name,
      unit: row.unit,
      points: row.points,
      move: row.move,
    })),
  };
}
