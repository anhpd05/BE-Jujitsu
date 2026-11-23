import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { generateId } from '../../common/utils';
import { User } from './entities/user.entity';

const POSTGRES_UNIQUE_VIOLATION = '23505'; // mã lỗi Postgres khi trùng unique index

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User) private readonly repo: Repository<User>,
  ) {}

  // Tìm fan theo email (kèm passwordHash); không thấy thì trả null.
  // Chỉ hàm này lấy passwordHash (cột select:false). Email đã chuẩn hóa chữ thường trước khi gọi.
  // So lower(email) để Postgres dùng được index uq_users_email_ci (index tạo trên lower(email)).
  findByEmailWithPassword(email: string) {
    return this.repo
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('lower(user.email) = :email', { email })
      .getOne();
  }

  // Tìm fan theo id; không thấy thì trả null.
  findById(id: string) {
    return this.repo.findOneBy({ id });
  }

  // Tạo fan mới với id sinh tự động, trả bản ghi đã lưu; email trùng thì lỗi 409.
  async createUser(data: {
    email: string;
    passwordHash: string;
    fullName: string;
    phone?: string;
  }): Promise<User> {
    const user = this.repo.create({
      ...data,
      id: generateId('us'),
      phone: data.phone ?? null,
    });
    try {
      return await this.repo.save(user);
    } catch (err) {
      // Không kiểm "email có chưa" trước rồi mới insert: 2 request cùng lúc sẽ cùng lọt. Để unique index chặn.
      if (isUniqueViolation(err)) throw new ConflictException('EMAIL_EXISTS');
      throw err;
    }
  }

  // Cập nhật full_name/phone của fan trong DB.
  // Chỉ truyền trường có giá trị: TypeORM 1.x báo lỗi khi gặp undefined.
  async updateProfile(
    id: string,
    changes: { fullName?: string; phone?: string },
  ): Promise<void> {
    await this.repo.update({ id }, changes);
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
