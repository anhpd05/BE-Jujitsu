import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { SUPER_ADMIN, type AccountType } from '@org/guards/auth.model';
import { PROFILE_CACHE_TTL_SECONDS, REDIS_KEYS } from '../../common/constants';
import { AdminsRepository } from '../admins/admins.repository';
import { UsersRepository } from '../users/users.repository';

// Hồ sơ của chính người đang đăng nhập, có cache Redis (cache-aside).
// Chỉ dùng để hiển thị; làm mới token và kiểm quyền không đọc cache này (Q1).
// Chấp nhận: GET đọc DB cũ đúng lúc PATCH vừa xóa cache thì bản cũ có thể nằm lại tới hết TTL.
@Injectable()
export class MeService {
  private readonly logger = new Logger(MeService.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly users: UsersRepository,
    private readonly admins: AdminsRepository,
  ) {}

  // Lấy hồ sơ fan theo id (từ cache hoặc DB); không có thì lỗi 404.
  getUserProfile(userId: string) {
    return this.getFromCacheOrLoad('user', userId, async () => {
      const user = await this.users.findById(userId);
      if (!user) return null;
      return {
        id: user.id,
        email: user.email,
        full_name: user.fullName,
        phone: user.phone,
        status: user.status,
      };
    });
  }

  // Lấy hồ sơ admin theo id (từ cache hoặc DB); không có thì lỗi 404.
  // permissions đầy đủ (id, module, method, path, name) để FE dựng menu; guard thì dùng perms trong JWT.
  // SUPER_ADMIN trả [] vì được qua mọi kiểm quyền (FE dựa vào role).
  getAdminProfile(adminId: string) {
    return this.getFromCacheOrLoad('admin', adminId, async () => {
      const admin = await this.admins.findByIdWithPermissions(adminId);
      if (!admin) return null;
      return {
        id: admin.id,
        email: admin.email,
        full_name: admin.fullName,
        status: admin.status,
        role: admin.role.code,
        permissions:
          admin.role.code === SUPER_ADMIN
            ? []
            : admin.role.permissions.map((p) => ({
                id: p.id,
                module: p.module,
                method: p.method,
                path: p.path,
                name: p.name,
              })),
      };
    });
  }

  // Ghi thay đổi hồ sơ fan vào DB, xóa cache rồi trả hồ sơ mới; xóa cache hỏng thì lỗi 503.
  async updateUserProfile(
    userId: string,
    changes: { fullName?: string; phone?: string },
  ) {
    await this.users.updateProfile(userId, changes);
    // Xóa cache SAU khi ghi DB: lần đọc kế tiếp lấy dữ liệu mới. Xóa hỏng thì báo lỗi, không trả dữ liệu cũ.
    try {
      await this.redis.del(REDIS_KEYS.profile('user', userId));
    } catch {
      throw new ServiceUnavailableException('PROFILE_CACHE_UNAVAILABLE');
    }
    return this.getUserProfile(userId);
  }

  // Có trong Redis thì trả luôn; không có thì gọi loadFromDb rồi cất vào Redis.
  // Redis lỗi thì bỏ qua cache, vẫn đọc DB: cache hỏng không làm hỏng API.
  private async getFromCacheOrLoad<T>(
    type: AccountType,
    id: string,
    loadFromDb: () => Promise<T | null>,
  ): Promise<T> {
    const cacheKey = REDIS_KEYS.profile(type, id);
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch {
      this.logger.warn(`Không đọc được cache hồ sơ ${type}`);
    }

    const profile = await loadFromDb();
    if (!profile) throw new NotFoundException('PROFILE_NOT_FOUND');
    try {
      await this.redis.set(cacheKey, JSON.stringify(profile), {
        expiration: { type: 'EX', value: PROFILE_CACHE_TTL_SECONDS },
      });
    } catch {
      this.logger.warn(`Không ghi được cache hồ sơ ${type}`);
    }
    return profile;
  }
}
