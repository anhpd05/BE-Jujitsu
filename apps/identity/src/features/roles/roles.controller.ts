import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';
import { AdminRoute } from '@org/guards/auth.guard';
import { CreateRoleDto } from './dto/create-role.dto';
import { SetRolePermissionsDto } from './dto/set-role-permissions.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RolesService } from './roles.service';
import type { IRoleWithCount } from './types/roles.types';

// Mô tả tham số :id trên Swagger; ô id hiện mô tả này làm chữ mờ hướng dẫn.
const ROLE_ID_PARAM = { name: 'id', description: 'Id vai trò (số)' };

// Admin CMS quản lý role: xem theo quyền ROLES_LIST, ghi (tạo, đổi tên, xóa, gán quyền) chỉ SUPER_ADMIN.
@Controller('admin/roles')
export class AdminRolesController {
  constructor(private readonly roleAccounts: RolesService) {}

  // Trả mọi role kèm số admin giữ role và id các quyền của role.
  @AdminRoute('ROLES_LIST')
  @Get()
  async listRoles() {
    const roles = await this.roleAccounts.listRoles();
    return roles.map(toRoleResponse);
  }

  // SUPER_ADMIN tạo role tùy biến, trả role vừa tạo (201); mã trùng thì 409 ROLE_CODE_EXISTS.
  @AdminRoute('SUPER_ADMIN')
  @Post()
  async createRole(@Body() dto: CreateRoleDto) {
    return toRoleResponse(await this.roleAccounts.createRole(dto));
  }

  // SUPER_ADMIN đổi tên role tùy biến, trả role sau khi đổi; role hệ thống thì 403, không có thì 404.
  @AdminRoute('SUPER_ADMIN')
  @Patch(':id')
  @ApiParam(ROLE_ID_PARAM)
  async renameRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRoleDto,
  ) {
    return toRoleResponse(await this.roleAccounts.renameRole(id, dto.name));
  }

  // SUPER_ADMIN xóa mềm role tùy biến, trả 204; role hệ thống thì 403, còn admin giữ thì 409, không có thì 404.
  @AdminRoute('SUPER_ADMIN')
  @Delete(':id')
  @HttpCode(204)
  @ApiParam(ROLE_ID_PARAM)
  async deleteRole(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.roleAccounts.deleteRole(id);
  }

  // SUPER_ADMIN thay toàn bộ quyền của role, trả role sau khi lưu; thiếu quyền phụ thuộc thì 400.
  @AdminRoute('SUPER_ADMIN')
  @Put(':id/permissions')
  @ApiParam(ROLE_ID_PARAM) // swagger hiển thị ô id có chữ mờ hướng dẫn
  async setRolePermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetRolePermissionsDto,
  ) {
    return toRoleResponse(
      await this.roleAccounts.setRolePermissions(id, dto.permission_ids),
    );
  }
}

// Đổi role sang response (snake_case); permission_ids tăng dần.
function toRoleResponse({ role, adminCount }: IRoleWithCount) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    is_system: role.isSystem,
    admin_count: adminCount,
    permission_ids: role.permissions
      .map((permission) => permission.id)
      .sort((a, b) => a - b),
  };
}
