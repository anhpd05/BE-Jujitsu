import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';
import { AdminRoute, CurrentUser } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { AdminsService } from './admins.service';
import { CreateAdminDto } from './dto/create-admin.dto';
import { UpdateAdminDto } from './dto/update-admin.dto';
import type { Admin } from './entities/admin.entity';
import type { IAdminChanges } from './types/admins.types';

// Admin CMS quản lý tài khoản admin: xem theo quyền ADMINS_LIST, ghi (tạo, gán role, khóa) chỉ SUPER_ADMIN.
@Controller('admin/admins')
export class AdminAccountsController {
  constructor(private readonly adminAccounts: AdminsService) {}

  // Trả mọi tài khoản admin kèm role; không bao giờ có password_hash.
  @AdminRoute('ADMINS_LIST')
  @Get()
  async listAdmins() {
    const admins = await this.adminAccounts.listAdmins();
    return admins.map(toAdminAccountResponse);
  }

  // SUPER_ADMIN tạo admin bằng mật khẩu tạm, trả admin vừa tạo (201); email trùng thì 409, role SUPER_ADMIN thì 403.
  @AdminRoute('SUPER_ADMIN')
  @Post()
  async createAdmin(@Body() dto: CreateAdminDto) {
    const createdAdmin = await this.adminAccounts.createAdmin({
      email: dto.email,
      password: dto.password,
      fullName: dto.full_name,
      roleId: dto.role_id,
    });
    return toAdminAccountResponse(createdAdmin);
  }

  // SUPER_ADMIN đổi role hoặc khóa/mở khóa admin khác, trả admin sau khi sửa; body rỗng thì 400 EMPTY_UPDATE.
  @AdminRoute('SUPER_ADMIN')
  @Patch(':id')
  @ApiParam({ name: 'id', description: 'Id admin, dạng ad_...' })
  async updateAdmin(
    @CurrentUser() user: IAuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAdminDto,
  ) {
    const changes: IAdminChanges = {};
    if (dto.role_id !== undefined) changes.roleId = dto.role_id;
    if (dto.status !== undefined) changes.status = dto.status;
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    return toAdminAccountResponse(
      await this.adminAccounts.updateAdmin(user.id, id, changes),
    );
  }
}

// Đổi admin sang response (snake_case); không bao giờ có password_hash.
function toAdminAccountResponse(admin: Admin) {
  return {
    id: admin.id,
    email: admin.email,
    full_name: admin.fullName,
    status: admin.status,
    role: { id: admin.role.id, code: admin.role.code, name: admin.role.name },
    created_at: admin.createdAt,
    updated_at: admin.updatedAt,
  };
}
