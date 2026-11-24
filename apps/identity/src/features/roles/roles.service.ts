import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  findMissingRequires,
  isPermissionCode,
} from '@org/contracts/permissions';
import { SUPER_ADMIN } from '@org/guards/auth.model';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { PG_INT_MAX } from '../../common/constants';
import { clearAdminProfileCache, isUniqueViolation } from '../../common/utils';
import { Admin } from '../admins/entities/admin.entity';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from './entities/role.entity';
import type { IRoleWithCount } from './types/roles.types';

// Quản lý role: tạo, đổi tên, xóa mềm role tùy biến và thay toàn bộ quyền của role. Role hệ thống (is_system) không
// đổi tên, không xóa; role SUPER_ADMIN không sửa quyền.
@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissions: Repository<Permission>,
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly dataSource: DataSource,
  ) {}

  // Trả mọi role (cũ trước) kèm quyền và số admin chưa xóa đang giữ role.
  async listRoles(): Promise<IRoleWithCount[]> {
    const roles = await this.roles.find({
      relations: { permissions: true },
      order: { id: 'ASC' },
    });
    return Promise.all(
      roles.map(async (role) => ({
        role,
        adminCount: await this.admins.countBy({ roleId: role.id }),
      })),
    );
  }

  // Trả một role kèm quyền và số admin giữ nó; không có thì 404 ROLE_NOT_FOUND.
  async getRole(id: number): Promise<IRoleWithCount> {
    this.assertRoleIdInRange(id);
    const role = await this.roles.findOne({
      where: { id },
      relations: { permissions: true },
    });
    if (!role) throw new NotFoundException('ROLE_NOT_FOUND');
    return { role, adminCount: await this.admins.countBy({ roleId: id }) };
  }

  // Tạo role tùy biến (không phải role hệ thống, chưa có quyền); mã trùng (kể cả role đã xóa mềm) thì 409 ROLE_CODE_EXISTS.
  async createRole(input: {
    code: string;
    name: string;
  }): Promise<IRoleWithCount> {
    try {
      const created = await this.roles.save(
        this.roles.create({
          code: input.code,
          name: input.name,
          isSystem: false,
        }),
      );
      return await this.getRole(created.id);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictException('ROLE_CODE_EXISTS');
      throw err;
    }
  }

  // Đổi tên role tùy biến; role hệ thống thì 403 ROLE_SYSTEM_LOCKED, không có thì 404 ROLE_NOT_FOUND.
  async renameRole(id: number, name: string): Promise<IRoleWithCount> {
    const { role } = await this.getRole(id);
    if (role.isSystem) throw new ForbiddenException('ROLE_SYSTEM_LOCKED');
    await this.roles.update({ id, deletedAt: IsNull() }, { name });
    return this.getRole(id);
  }

  // Xóa mềm role tùy biến chưa có admin nào giữ. Khóa dòng role trong transaction để không có admin nào được gán role
  // này giữa lúc đếm và lúc xóa (AdminsService khóa chia sẻ cùng dòng khi gán).
  async deleteRole(id: number): Promise<void> {
    this.assertRoleIdInRange(id);
    await this.dataSource.transaction(async (manager) => {
      const role = await manager.findOne(Role, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!role) throw new NotFoundException('ROLE_NOT_FOUND');
      if (role.isSystem) throw new ForbiddenException('ROLE_SYSTEM_LOCKED');
      if ((await manager.countBy(Admin, { roleId: id })) > 0) {
        throw new ConflictException('ROLE_IN_USE');
      }
      await manager.softDelete(Role, { id });
    });
  }

  // Thay toàn bộ quyền của role bằng danh sách id; kiểm quyền có trong danh mục và đủ quyền phụ thuộc, rồi xóa cache
  // hồ sơ của mọi admin giữ role để /admin/me thấy quyền mới ngay.
  async setRolePermissions(
    id: number,
    permissionIds: number[],
  ): Promise<IRoleWithCount> {
    this.assertRoleIdInRange(id);
    const role = await this.roles.findOneBy({ id });
    if (!role) throw new NotFoundException('ROLE_NOT_FOUND');
    // SUPER_ADMIN qua mọi kiểm quyền bằng role, gán quyền cho nó vô nghĩa và dễ gây hiểu nhầm trên CMS.
    if (role.code === SUPER_ADMIN)
      throw new ForbiddenException('ROLE_SYSTEM_LOCKED');
    const rows =
      permissionIds.length > 0
        ? await this.permissions.findBy({ id: In(permissionIds) })
        : [];
    if (
      rows.length !== permissionIds.length ||
      rows.some((row) => !isPermissionCode(row.code))
    ) {
      throw new BadRequestException('PERMISSION_NOT_FOUND');
    }
    const missing = findMissingRequires(rows.map((row) => row.code));
    if (missing.length > 0) {
      // Giữ message là mã lỗi như mọi lỗi khác (FE đọc message); missing cho biết thiếu quyền nào (Q13).
      throw new BadRequestException({
        statusCode: 400,
        message: 'PERMISSION_DEPENDENCY_MISSING',
        error: 'Bad Request',
        missing,
      });
    }
    role.permissions = rows;
    await this.roles.save(role);
    const holders = await this.admins.find({
      where: { roleId: id },
      select: { id: true },
    });
    await clearAdminProfileCache(
      this.redis,
      holders.map((admin) => admin.id),
    );
    return this.getRole(id);
  }

  // Id lớn hơn kiểu integer của cột SERIAL thì coi như không có role, tránh Postgres lỗi 500.
  private assertRoleIdInRange(id: number): void {
    if (id > PG_INT_MAX) throw new NotFoundException('ROLE_NOT_FOUND');
  }
}
