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
import { LIST_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { CccdImageService } from '../uploads/cccd-image.service';
import { AthletesService } from './athletes.service';
import { CreateAthleteDto } from './dto/create-athlete.dto';
import { ListAthletesQueryDto } from './dto/list-athletes-query.dto';
import { UpdateAthleteDto } from './dto/update-athlete.dto';
import type { Athlete } from './entities/athlete.entity';
import type { IAthleteChanges } from './types/athletes.types';

// CMS của BTC quản lý hồ sơ VĐV; chỉ admin vì hồ sơ có số CCCD. Quyền nằm trong danh mục @org/contracts/permissions.
@Controller('admin/athletes')
export class AdminAthletesController {
  constructor(
    private readonly athletes: AthletesService,
    private readonly cccdImages: CccdImageService,
  ) {}

  // Trả một trang VĐV (mặc định 20 dòng, mới tạo trước), lọc theo club_id, is_active; search tìm trong họ tên, CCCD.
  @AdminRoute('ATHLETES_LIST')
  @Get()
  async listAthletes(@Query() query: ListAthletesQueryDto) {
    const result = await this.athletes.listAthletes({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      clubId: query.club_id,
      search: query.search,
      isActive: query.is_active,
    });
    return {
      items: result.items.map((athlete) => this.toResponse(athlete)),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  }

  // Trả chi tiết một VĐV kèm tên CLB; không có thì 404.
  @AdminRoute('ATHLETES_DETAIL')
  @Get(':id')
  async getAthlete(@Param('id', ParseDbIdPipe) id: number) {
    return this.toResponse(await this.athletes.getAthlete(id));
  }

  // Thêm VĐV vào CLB club_id, trả VĐV vừa tạo (201); CLB không có thì 404.
  @AdminRoute('ATHLETES_CREATE')
  @Post()
  async createAthlete(@Body() dto: CreateAthleteDto) {
    return this.toResponse(await this.athletes.createAthlete(dto));
  }

  // Sửa VĐV (không đổi CLB), trả VĐV sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('ATHLETES_UPDATE')
  @Patch(':id')
  async updateAthlete(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateAthleteDto,
  ) {
    const changes: IAthleteChanges = {};
    if (dto.full_name !== undefined) changes.fullName = dto.full_name;
    if (dto.gender !== undefined) changes.gender = dto.gender;
    if (dto.dob !== undefined) changes.dob = dto.dob;
    if (dto.cccd !== undefined) changes.cccd = dto.cccd;
    if (dto.cccd_front_url !== undefined)
      changes.cccdFront = dto.cccd_front_url;
    if (dto.cccd_back_url !== undefined) changes.cccdBack = dto.cccd_back_url;
    if (dto.avatar_url !== undefined) changes.avatar = dto.avatar_url;
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    return this.toResponse(await this.athletes.updateAthlete(id, changes));
  }

  // Xóa mềm VĐV, trả 204; không có thì 404.
  @AdminRoute('ATHLETES_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteAthlete(@Param('id', ParseDbIdPipe) id: number) {
    await this.athletes.deleteAthlete(id);
  }

  // Response của VĐV kèm link xem ảnh CCCD (ảnh riêng tư không mở thẳng link đã lưu được).
  private toResponse(athlete: Athlete) {
    return {
      ...toAthleteResponse(athlete),
      cccd_front_view_url: this.cccdImages.toViewUrl(athlete.cccdFront),
      cccd_back_view_url: this.cccdImages.toViewUrl(athlete.cccdBack),
    };
  }
}

// Đổi VĐV (đã nạp kèm CLB) sang response cho admin (snake_case).
function toAthleteResponse(athlete: Athlete) {
  return {
    id: athlete.id,
    club_id: athlete.clubId,
    club_name: athlete.club.name,
    full_name: athlete.fullName,
    gender: athlete.gender,
    dob: athlete.dob,
    cccd: athlete.cccd,
    cccd_front_url: athlete.cccdFront,
    cccd_back_url: athlete.cccdBack,
    avatar_url: athlete.avatar,
    is_active: athlete.isActive,
    created_at: athlete.createdAt,
    updated_at: athlete.updatedAt,
  };
}
