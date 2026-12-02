import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { DisciplinesService } from './disciplines.service';
import { CreateDisciplineDto } from './dto/create-discipline.dto';
import { ListDisciplinesQueryDto } from './dto/list-disciplines-query.dto';
import { UpdateDisciplineDto } from './dto/update-discipline.dto';
import type {
  IDisciplineChanges,
  IDisciplineWithUsage,
} from './types/disciplines.types';

// CMS của BTC quản lý loại hình thi đấu (dùng chung mọi giải). Quyền nằm trong danh mục @org/contracts/permissions.
@Controller('admin/disciplines')
export class AdminDisciplinesController {
  constructor(private readonly disciplines: DisciplinesService) {}

  // Trả mọi loại hình theo thứ tự hiển thị (không phân trang), kèm used_by là số hạng mục đang dùng; is_active lọc bật/tắt.
  @AdminRoute('DISCIPLINES_LIST')
  @Get()
  async listDisciplines(@Query() query: ListDisciplinesQueryDto) {
    const items = await this.disciplines.listDisciplines(query.is_active);
    return items.map(toDisciplineResponse);
  }

  // Thêm loại hình, trả loại hình vừa tạo (201); mã trùng thì 409.
  @AdminRoute('DISCIPLINES_CREATE')
  @Post()
  async createDiscipline(@Body() dto: CreateDisciplineDto) {
    return toDisciplineResponse(await this.disciplines.createDiscipline(dto));
  }

  // Sửa loại hình, trả loại hình sau khi sửa; body rỗng thì 400, không có thì 404, mã trùng thì 409.
  @AdminRoute('DISCIPLINES_UPDATE')
  @Patch(':id')
  async updateDiscipline(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateDisciplineDto,
  ) {
    const changes: IDisciplineChanges = {};
    if (dto.code !== undefined) changes.code = dto.code;
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.short_code !== undefined) changes.shortCode = dto.short_code;
    if (dto.description !== undefined) changes.description = dto.description;
    if (dto.display_order !== undefined) {
      changes.displayOrder = dto.display_order;
    }
    if (dto.round_count !== undefined) changes.roundCount = dto.round_count;
    if (dto.round_seconds !== undefined) {
      changes.roundSeconds = dto.round_seconds;
    }
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    return toDisciplineResponse(
      await this.disciplines.updateDiscipline(id, changes),
    );
  }

  // Xóa mềm loại hình, trả 204; không có thì 404, còn hạng mục đang dùng thì 409 DISCIPLINE_IN_USE.
  @AdminRoute('DISCIPLINES_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteDiscipline(@Param('id', ParseDbIdPipe) id: number) {
    await this.disciplines.deleteDiscipline(id);
  }
}

// Đổi loại hình sang response cho admin (snake_case).
function toDisciplineResponse({ discipline, usedBy }: IDisciplineWithUsage) {
  return {
    id: discipline.id,
    code: discipline.code,
    name: discipline.name,
    short_code: discipline.shortCode,
    description: discipline.description,
    display_order: discipline.displayOrder,
    is_active: discipline.isActive,
    round_count: discipline.roundCount,
    round_seconds: discipline.roundSeconds,
    used_by: usedBy,
    created_at: discipline.createdAt,
    updated_at: discipline.updatedAt,
  };
}
