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
import { SUPER_ADMIN } from '@org/guards/auth.model';
import { PROFILE_CACHE_TTL_SECONDS, REDIS_KEYS } from '../../common/constants';
import { AdminsRepository } from '../admins/admins.repository';
import { UsersRepository } from '../users/users.repository';
import {
  adminProfileToHash,
  readAdminProfileHash,
  readUserProfileHash,
  userProfileToHash,
} from './profile-cache';
import type { IAdminProfile, IUserProfile } from './types/auth.types';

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
  getUserProfile(userId: string): Promise<IUserProfile> {
    return this.getFromCacheOrLoad({
      cacheKey: REDIS_KEYS.profile('user', userId),
      readHash: readUserProfileHash,
      toHash: userProfileToHash,
      loadFromDb: async () => {
        const user = await this.users.findById(userId);
        if (!user) return null;
        return {
          id: user.id,
          email: user.email,
          full_name: user.fullName,
          phone: user.phone,
          status: user.status,
        };
      },
    });
  }

  // Lấy hồ sơ admin theo id (từ cache hoặc DB); không có thì lỗi 404.
  // permissions đầy đủ (id, module, method, path, name) để FE dựng menu; guard thì dùng perms trong JWT.
  // SUPER_ADMIN trả [] vì được qua mọi kiểm quyền (FE dựa vào role).
  getAdminProfile(adminId: string): Promise<IAdminProfile> {
    return this.getFromCacheOrLoad({
      cacheKey: REDIS_KEYS.profile('admin', adminId),
      readHash: readAdminProfileHash,
      toHash: adminProfileToHash,
      loadFromDb: async () => {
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
      },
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

  // Có Hash trong Redis thì đọc ra trả luôn; không có thì gọi loadFromDb rồi ghi Hash vào Redis.
  // Redis lỗi thì bỏ qua cache, vẫn đọc DB: cache hỏng không làm hỏng API.
  private async getFromCacheOrLoad<T>(source: {
    cacheKey: string;
    readHash: (hash: Record<string, string>) => T | null;
    toHash: (profile: T) => Record<string, string>;
    loadFromDb: () => Promise<T | null>;
  }): Promise<T> {
    const { cacheKey } = source;
    try {
      const cached = source.readHash(await this.redis.hGetAll(cacheKey));
      if (cached) return cached;
    } catch {
      this.logger.warn(`Không đọc được cache ${cacheKey}`);
    }

    const profile = await source.loadFromDb();
    if (!profile) throw new NotFoundException('PROFILE_NOT_FOUND');
    try {
      // DEL trước HSET: khóa cũ còn dạng khác (String của bản trước) hoặc thừa field thì không lẫn vào hồ sơ mới.
      await this.redis
        .multi()
        .del(cacheKey)
        .hSet(cacheKey, source.toHash(profile))
        .expire(cacheKey, PROFILE_CACHE_TTL_SECONDS)
        .exec();
    } catch {
      this.logger.warn(`Không ghi được cache ${cacheKey}`);
    }
    return profile;
  }
}
