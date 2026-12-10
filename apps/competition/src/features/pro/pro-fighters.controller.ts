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
import { SaveProFighterDto } from './dto/save-pro-fighter.dto';
import { ProFightersService } from './pro-fighters.service';
import type { IProFighterWithRecord } from './types/pro.types';

// CMS quản lý hồ sơ võ sĩ PRO.
@Controller('admin/pro/fighters')
export class AdminProFightersController {
  constructor(private readonly fighters: ProFightersService) {}

  // Trả mọi võ sĩ kèm thành tích tổng (gốc + kết quả trên thẻ đấu).
  @AdminRoute('PRO_FIGHTERS_LIST')
  @Get()
  async listFighters() {
    return (await this.fighters.listFighters()).map(toFighterResponse);
  }

  // Thêm võ sĩ, trả { id } (201).
  @AdminRoute('PRO_FIGHTERS_CREATE')
  @Post()
  async createFighter(@Body() dto: SaveProFighterDto) {
    return { id: await this.fighters.createFighter(dto) };
  }

  // Sửa hồ sơ (204); thành tích gửi lên là tổng, thấp hơn số trận trên thẻ đấu thì 400 RECORD_BELOW_CARD.
  @AdminRoute('PRO_FIGHTERS_UPDATE')
  @Patch(':id')
  @HttpCode(204)
  async updateFighter(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SaveProFighterDto,
  ) {
    await this.fighters.updateFighter(id, dto);
  }

  // Xóa mềm võ sĩ (204); đang có trên thẻ đấu thì 409 FIGHTER_IN_USE.
  @AdminRoute('PRO_FIGHTERS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteFighter(@Param('id', ParseDbIdPipe) id: number) {
    await this.fighters.deleteFighter(id);
  }
}

// Đổi võ sĩ sang response (snake_case).
function toFighterResponse({ fighter, record }: IProFighterWithRecord) {
  return {
    id: fighter.id,
    full_name: fighter.fullName,
    nickname: fighter.nickname,
    division: fighter.division,
    unit: fighter.unit,
    corner: fighter.corner,
    rank: fighter.rank,
    win: record.win,
    loss: record.loss,
    draw: record.draw,
    is_active: fighter.isActive,
    photo_url: fighter.photoUrl,
  };
}
