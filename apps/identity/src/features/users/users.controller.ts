import {
  BadRequestException,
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
import { ApiParam } from '@nestjs/swagger';
import { ADMIN_MODULES } from '@org/configuration/admin-modules';
import { AdminRoute } from '@org/guards/auth.guard';
import { ADMIN_USERS_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { CreateUserDto } from './dto/create-user.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import type { User } from './entities/user.entity';
import type { IUserChanges } from './types/users.types';
import { UsersService } from './users.service';

// Mô tả tham số :id trên Swagger; ô id hiện mô tả này làm chữ mờ hướng dẫn.
const USER_ID_PARAM = { name: 'id', description: 'Id fan, dạng us_...' };

// Admin CMS quản lý tài khoản fan. Quyền của từng route do PermissionSyncService ghi vào bảng permissions lúc khởi động.
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly userAccounts: UsersService) {}

  // Trả một trang fan (mặc định 20 dòng, mới tạo trước), lọc theo search, status; include_deleted=true thì có cả fan đã xóa.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Xem danh sách fan' })
  @Get()
  async listUsers(@Query() query: ListUsersQueryDto) {
    const result = await this.userAccounts.listUsers({
      page: query.page ?? 1,
      limit: query.limit ?? ADMIN_USERS_DEFAULT_PAGE_SIZE,
      search: query.search,
      status: query.status,
      includeDeleted: query.include_deleted ?? false,
    });
    return {
      items: result.items.map(toAdminUserResponse),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  }

  // Trả chi tiết một fan, kể cả fan đã xóa mềm; không có thì 404.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Xem chi tiết fan' })
  @Get(':id')
  @ApiParam(USER_ID_PARAM)
  async getUser(@Param('id') id: string) {
    return toAdminUserResponse(await this.userAccounts.getUser(id));
  }

  // Admin tạo fan mới, trả fan vừa tạo (201); email trùng thì 409.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Tạo tài khoản fan' })
  @Post()
  async createUser(@Body() dto: CreateUserDto) {
    const createdUser = await this.userAccounts.createUser(dto);
    // Đọc lại từ DB để response có đủ cột do DB điền (created_at, updated_at, deleted_at).
    return toAdminUserResponse(await this.userAccounts.getUser(createdUser.id));
  }

  // Sửa full_name, phone, status của fan, trả fan sau khi sửa; body rỗng thì 400, fan không có hoặc đã xóa thì 404.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Sửa tài khoản fan' })
  @Patch(':id')
  @ApiParam(USER_ID_PARAM)
  async updateUser(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    const changes: IUserChanges = {};
    if (dto.full_name !== undefined) changes.fullName = dto.full_name;
    if (dto.phone !== undefined) changes.phone = dto.phone;
    if (dto.status !== undefined) changes.status = dto.status;
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    return toAdminUserResponse(await this.userAccounts.updateUser(id, changes));
  }

  // Xóa mềm fan, trả 204 không có body; fan không có hoặc đã xóa thì 404.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Xóa tài khoản fan' })
  @Delete(':id')
  @ApiParam(USER_ID_PARAM)
  @HttpCode(204)
  async deleteUser(@Param('id') id: string) {
    await this.userAccounts.softDeleteUser(id);
  }

  // Khôi phục fan đã xóa mềm, trả fan; không có thì 404.
  @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Khôi phục tài khoản fan' })
  @Post(':id/restore')
  @ApiParam(USER_ID_PARAM)
  @HttpCode(200)
  async restoreUser(@Param('id') id: string) {
    return toAdminUserResponse(await this.userAccounts.restoreUser(id));
  }
}

// Đổi fan sang response cho admin (snake_case); không bao giờ có password_hash.
function toAdminUserResponse(user: User) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.fullName,
    phone: user.phone,
    status: user.status,
    is_deleted: user.deletedAt != null,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
    deleted_at: user.deletedAt,
  };
}
