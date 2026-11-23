import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import * as bcrypt from 'bcrypt';
import {
  type FindOptionsWhere,
  ILike,
  IsNull,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { BCRYPT_COST, REDIS_KEYS } from '../../common/constants';
import { generateId } from '../../common/utils';
import type { CreateUserDto } from './dto/create-user.dto';
import { User } from './entities/user.entity';
import type {
  IUserChanges,
  IUserListFilter,
  IUserListPage,
} from './types/users.types';

const POSTGRES_UNIQUE_VIOLATION = '23505'; // mã lỗi Postgres khi trùng unique index

// Tài khoản fan: tạo fan (đăng ký và admin tạo dùng chung hàm này) và các thao tác admin quản lý fan.
// Xóa là xóa mềm: findOne/findOneBy của AuthService tự bỏ fan đã xóa, nên login/refresh của fan đó tự bị từ chối.
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
  ) {}

  // Tạo fan: băm mật khẩu bằng bcrypt rồi lưu, trả fan vừa tạo; email trùng (kể cả fan đã xóa mềm) thì lỗi 409.
  async createUser(input: CreateUserDto): Promise<User> {
    const user = this.users.create({
      id: generateId('us'),
      email: input.email,
      passwordHash: await bcrypt.hash(input.password, BCRYPT_COST),
      fullName: input.full_name,
      phone: input.phone ?? null,
    });
    try {
      await this.users.save(user);
    } catch (err) {
      // Không kiểm "email có chưa" trước rồi mới insert: 2 request cùng lúc sẽ cùng lọt. Để unique index chặn.
      if (isUniqueViolation(err)) throw new ConflictException('EMAIL_EXISTS');
      throw err;
    }
    return user;
  }

  // Trả một trang fan, mới tạo đứng trước; search tìm trong email hoặc tên, không phân biệt hoa thường.
  async listUsers(filter: IUserListFilter): Promise<IUserListPage> {
    const statusWhere: FindOptionsWhere<User> = filter.status
      ? { status: filter.status }
      : {};
    // where là mảng = OR: khớp email HOẶC khớp tên, cả hai cùng điều kiện status.
    const where = filter.search
      ? [
          { ...statusWhere, email: ILike(`%${filter.search}%`) },
          { ...statusWhere, fullName: ILike(`%${filter.search}%`) },
        ]
      : statusWhere;
    const [items, total] = await this.users.findAndCount({
      where,
      withDeleted: filter.includeDeleted,
      // Thêm id để thứ tự luôn cố định khi nhiều fan cùng created_at: lật trang không lặp hay sót dòng.
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    });
    return { items, total, page: filter.page, limit: filter.limit };
  }

  // Lấy một fan theo id, kể cả fan đã xóa mềm; không có thì lỗi 404.
  async getUser(id: string): Promise<User> {
    const user = await this.users.findOne({
      where: { id },
      withDeleted: true,
    });
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    return user;
  }

  // Sửa tên, SĐT, trạng thái của fan chưa bị xóa, trả fan sau khi sửa; fan không có hoặc đã xóa thì 404.
  async updateUser(id: string, changes: IUserChanges): Promise<User> {
    // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE,
    // nên fan vừa bị xóa ở request khác cũng không bị sửa.
    const result = await this.users.update(
      { id, deletedAt: IsNull() },
      changes,
    );
    if (!result.affected) throw new NotFoundException('USER_NOT_FOUND');
    await this.clearProfileCache(id);
    return this.getUser(id);
  }

  // Xóa mềm fan (ghi deleted_at); fan không có hoặc đã xóa thì 404.
  async softDeleteUser(id: string): Promise<void> {
    // softDelete() chỉ ghi vào dòng chưa xóa (TypeORM tự thêm deleted_at IS NULL): affected = 0 nghĩa là không có hoặc đã xóa.
    const result = await this.users.softDelete({ id });
    if (!result.affected) throw new NotFoundException('USER_NOT_FOUND');
    await this.clearProfileCache(id);
  }

  // Khôi phục fan đã xóa mềm rồi trả fan; fan chưa bị xóa thì trả luôn, không ghi gì. Không có thì 404.
  async restoreUser(id: string): Promise<User> {
    const user = await this.getUser(id);
    if (user.deletedAt === null) return user;
    await this.users.restore({ id });
    await this.clearProfileCache(id);
    return this.getUser(id);
  }

  // Xóa cache hồ sơ /me của fan để lần đọc sau lấy dữ liệu mới; Redis lỗi thì 503, không để /me trả dữ liệu cũ.
  private async clearProfileCache(id: string): Promise<void> {
    try {
      await this.redis.del(REDIS_KEYS.profile('user', id));
    } catch {
      throw new ServiceUnavailableException('PROFILE_CACHE_UNAVAILABLE');
    }
  }
}

// Kiểm lỗi có phải do trùng unique index của Postgres không.
function isUniqueViolation(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const driverError: unknown = err.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === POSTGRES_UNIQUE_VIOLATION
  );
}
