import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Admin } from './entities/admin.entity';

// Admin luôn được lấy kèm role + quyền, vì ký access token và trả /admin/me đều cần.
@Injectable()
export class AdminsRepository {
  constructor(
    @InjectRepository(Admin) private readonly repo: Repository<Admin>,
  ) {}

  // Tìm admin theo email (kèm role, quyền và passwordHash); không thấy thì trả null.
  // Chỉ hàm này lấy passwordHash (cột select:false). So lower(email) để dùng được index uq_admins_email_ci.
  findByEmailWithPassword(email: string) {
    return this.queryWithRoleAndPermissions()
      .addSelect('admin.passwordHash')
      .where('lower(admin.email) = :email', { email })
      .getOne();
  }

  // Tìm admin theo id (kèm role và quyền); không thấy thì trả null.
  findByIdWithPermissions(id: string) {
    return this.queryWithRoleAndPermissions()
      .where('admin.id = :id', { id })
      .getOne();
  }

  // Dựng sẵn câu truy vấn Admin nối với role và danh sách quyền; hàm gọi thêm điều kiện where.
  private queryWithRoleAndPermissions() {
    return this.repo
      .createQueryBuilder('admin')
      .innerJoinAndSelect('admin.role', 'role')
      .leftJoinAndSelect('role.permissions', 'permission');
  }
}
