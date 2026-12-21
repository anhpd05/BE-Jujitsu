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
import { ApiResponse } from '@nestjs/swagger';
import { ClubsService } from './clubs.service';
import { CreateClubDto } from './dto/create-club.dto';
import { UpdateClubDto } from './dto/update-club.dto';
import type { IClubChanges, IClubWithAthleteCount } from './types/clubs.types';

// CMS của BTC quản lý CLB. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/clubs')
export class AdminClubsController {
  constructor(private readonly clubs: ClubsService) {}

  // Trả mọi CLB theo tên A→Z (không phân trang), mỗi CLB kèm active_athletes là số VĐV đang hoạt động.
  @AdminRoute('CLUBS_LIST')
  @Get()
  async listClubs() {
    const items = await this.clubs.listClubs();
    return items.map(toClubResponse);
  }

  // Thêm CLB, trả CLB vừa tạo (201); tên viết tắt trùng CLB khác thì 409.
  @ApiResponse({
    status: 409,
    description: 'CLUB_SHORT_NAME_EXISTS: tên viết tắt trùng CLB khác',
  })
  @AdminRoute('CLUBS_CREATE')
  @Post()
  async createClub(@Body() dto: CreateClubDto) {
    return toClubResponse(await this.clubs.createClub(dto));
  }

  // Sửa CLB, trả CLB sau khi sửa; body rỗng thì 400, không có thì 404, tên viết tắt trùng thì 409.
  @AdminRoute('CLUBS_UPDATE')
  @Patch(':id')
  async updateClub(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateClubDto,
  ) {
    const changes: IClubChanges = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.short_name !== undefined) changes.shortName = dto.short_name;
    if (dto.city !== undefined) changes.city = dto.city;
    if (dto.contact_name !== undefined) changes.contactName = dto.contact_name;
    if (dto.contact_phone !== undefined) {
      changes.contactPhone = dto.contact_phone;
    }
    if (dto.email !== undefined) changes.email = dto.email;
    return toClubResponse(await this.clubs.updateClub(id, changes));
  }

  // Xóa mềm CLB, trả 204; không có thì 404, còn VĐV thì 409 CLUB_IN_USE.
  @ApiResponse({ status: 404, description: 'CLUB_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: 'CLUB_IN_USE: CLB còn vận động viên, không xóa được',
  })
  @AdminRoute('CLUBS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteClub(@Param('id', ParseDbIdPipe) id: number) {
    await this.clubs.deleteClub(id);
  }
}

// Đổi CLB sang response cho admin (snake_case).
function toClubResponse({ club, activeAthleteCount }: IClubWithAthleteCount) {
  return {
    id: club.id,
    name: club.name,
    short_name: club.shortName,
    city: club.city,
    contact_name: club.contactName,
    contact_phone: club.contactPhone,
    email: club.email,
    color: club.color,
    active_athletes: activeAthleteCount,
    created_at: club.createdAt,
    updated_at: club.updatedAt,
  };
}
