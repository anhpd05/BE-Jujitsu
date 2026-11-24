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
import { SUPER_ADMIN } from '@org/guards/auth.model';
import * as bcrypt from 'bcrypt';
import { DataSource, IsNull, Repository, type EntityManager } from 'typeorm';
import { BCRYPT_COST } from '../../common/constants';
import {
  clearAdminProfileCache,
  generateId,
  isUniqueViolation,
} from '../../common/utils';
import { Role } from '../roles/entities/role.entity';
import { Admin } from './entities/admin.entity';
import type { IAdminChanges, IAdminCreateInput } from './types/admins.types';

// Quản lý tài khoản admin (chỉ SUPER_ADMIN ghi): tạo bằng mật khẩu tạm, gán role, khóa/mở khóa. Không xóa admin.
@Injectable()
export class AdminsService {
  constructor(
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly dataSource: DataSource,
  ) {}

  // Trả mọi admin chưa xóa (mới tạo trước) kèm role.
  listAdmins(): Promise<Admin[]> {
    return this.admins.find({
      relations: { role: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  // Trả một admin kèm role; không có thì 404 ADMIN_NOT_FOUND.
  async getAdmin(id: string): Promise<Admin> {
    const admin = await this.admins.findOne({
      where: { id },
      relations: { role: true },
    });
    if (!admin) throw new NotFoundException('ADMIN_NOT_FOUND');
    return admin;
  }

  // Tạo admin với role đã chọn (không nhận SUPER_ADMIN), trả admin vừa tạo; email trùng thì 409 EMAIL_EXISTS.
  async createAdmin(input: IAdminCreateInput): Promise<Admin> {
    // Băm mật khẩu trước transaction (~0,25 giây) để không giữ khóa dòng role lâu.
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
    const id = generateId('ad');
    try {
      await this.dataSource.transaction(async (manager) => {
        await this.findAssignableRole(manager, input.roleId);
        await manager.save(
          Admin,
          manager.create(Admin, {
            id,
            email: input.email,
            passwordHash,
            fullName: input.fullName,
            roleId: input.roleId,
          }),
        );
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException('EMAIL_EXISTS');
      throw err;
    }
    return this.getAdmin(id);
  }

  // Đổi role hoặc trạng thái của admin khác (không sửa chính mình, không sửa admin SUPER_ADMIN), rồi xóa cache hồ sơ.
  // Khóa admin không hủy phiên Redis: lần làm mới token kế tiếp tự bị từ chối vì AuthService chỉ cho admin ACTIVE.
  async updateAdmin(
    callerId: string,
    id: string,
    changes: IAdminChanges,
  ): Promise<Admin> {
    if (callerId === id) throw new ForbiddenException('CANNOT_MODIFY_SELF');
    const target = await this.getAdmin(id);
    if (target.role.code === SUPER_ADMIN) {
      throw new ForbiddenException('SUPER_ADMIN_LOCKED');
    }
    await this.dataSource.transaction(async (manager) => {
      if (changes.roleId !== undefined) {
        await this.findAssignableRole(manager, changes.roleId);
      }
      const result = await manager.update(
        Admin,
        { id, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) throw new NotFoundException('ADMIN_NOT_FOUND');
    });
    await clearAdminProfileCache(this.redis, [id]);
    return this.getAdmin(id);
  }

  // Tìm role gán được cho admin và khóa chia sẻ dòng role: chặn RolesService.deleteRole xóa role này tới khi
  // transaction gán xong. Không có role thì 400 ROLE_NOT_FOUND; role SUPER_ADMIN thì 403 SUPER_ADMIN_NOT_ASSIGNABLE.
  private async findAssignableRole(
    manager: EntityManager,
    roleId: number,
  ): Promise<Role> {
    const role = await manager.findOne(Role, {
      where: { id: roleId },
      lock: { mode: 'pessimistic_read' },
    });
    if (!role) throw new BadRequestException('ROLE_NOT_FOUND');
    if (role.code === SUPER_ADMIN) {
      throw new ForbiddenException('SUPER_ADMIN_NOT_ASSIGNABLE');
    }
    return role;
  }
}
