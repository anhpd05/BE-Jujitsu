import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
} from '@nestjs/common';
import { AdminRoute, CurrentUser, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { UpdateMeDto } from './dto/update-me.dto';
import { MeService } from './me.service';

@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  // Trả hồ sơ của fan đang đăng nhập.
  @UserRoute()
  @Get()
  getMyProfile(@CurrentUser() user: IAuthUser) {
    return this.me.getUserProfile(user.id);
  }

  // Sửa full_name và/hoặc phone của fan đang đăng nhập, trả hồ sơ mới; không gửi trường nào thì lỗi 400.
  @UserRoute()
  @Patch()
  updateMyProfile(@CurrentUser() user: IAuthUser, @Body() dto: UpdateMeDto) {
    const changes: { fullName?: string; phone?: string } = {};
    if (dto.full_name !== undefined) changes.fullName = dto.full_name;
    if (dto.phone !== undefined) changes.phone = dto.phone;
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    return this.me.updateUserProfile(user.id, changes);
  }
}

@Controller('admin/me')
export class AdminMeController {
  constructor(private readonly me: MeService) {}

  // Trả hồ sơ (kèm role và quyền) của admin đang đăng nhập.
  // AdminRoute('ANY_ADMIN') cho phép mọi admin (SUPER_ADMIN hoặc admin role khác) vào route này, để FE hiện thông tin profile của chính admin đang đăng nhập.
  @AdminRoute('ANY_ADMIN')
  @Get()
  getMyProfile(@CurrentUser() user: IAuthUser) {
    return this.me.getAdminProfile(user.id);
  }
}
