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
import { CreateRefereeDto } from './dto/create-referee.dto';
import { UpdateRefereeDto } from './dto/update-referee.dto';
import type { Referee } from './entities/referee.entity';
import { RefereesService } from './referees.service';
import type { IRefereeChanges } from './types/referees.types';

// CMS: hồ sơ trọng tài của hệ thống. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/referees')
export class AdminRefereesController {
  constructor(private readonly referees: RefereesService) {}

  // Trả mọi hồ sơ theo tên A→Z (không phân trang), kèm CLB hiện tại.
  @AdminRoute('REFEREES_LIST')
  @Get()
  async listReferees() {
    const items = await this.referees.listReferees();
    return items.map(toRefereeResponse);
  }

  // Trả một hồ sơ; không có thì 404 REFEREE_NOT_FOUND.
  @AdminRoute('REFEREES_DETAIL')
  @Get(':id')
  async getReferee(@Param('id', ParseDbIdPipe) id: number) {
    return toRefereeResponse(await this.referees.getReferee(id));
  }

  // Thêm hồ sơ (201); CLB không có thì 404 CLUB_NOT_FOUND.
  @AdminRoute('REFEREES_CREATE')
  @Post()
  async createReferee(@Body() dto: CreateRefereeDto) {
    return toRefereeResponse(await this.referees.createReferee(dto));
  }

  // Sửa hồ sơ, trả hồ sơ sau khi sửa; body rỗng thì 400, không có thì 404. Không đổi bản chụp trong các giải.
  @AdminRoute('REFEREES_UPDATE')
  @Patch(':id')
  async updateReferee(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateRefereeDto,
  ) {
    const changes: IRefereeChanges = {};
    if (dto.name !== undefined) changes.fullName = dto.name;
    if (dto.level !== undefined) changes.level = dto.level;
    if (dto.nationality !== undefined) changes.nationality = dto.nationality;
    if (dto.birth_year !== undefined) changes.birthYear = dto.birth_year;
    if (dto.club_id !== undefined) changes.clubId = dto.club_id;
    return toRefereeResponse(await this.referees.updateReferee(id, changes));
  }

  // Xóa mềm hồ sơ, trả 204; không có thì 404, đang nằm trong giải chưa kết thúc thì 409 REFEREE_IN_USE.
  @AdminRoute('REFEREES_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteReferee(@Param('id', ParseDbIdPipe) id: number) {
    await this.referees.deleteReferee(id);
  }
}

// Đổi hồ sơ sang response cho admin (snake_case).
export function toRefereeResponse(referee: Referee) {
  return {
    id: referee.id,
    name: referee.fullName,
    level: referee.level,
    nationality: referee.nationality,
    birth_year: referee.birthYear,
    club_id: referee.clubId,
    club_name: referee.club?.name ?? null,
    club_short_name: referee.club?.shortName ?? null,
    created_at: referee.createdAt,
    updated_at: referee.updatedAt,
  };
}
