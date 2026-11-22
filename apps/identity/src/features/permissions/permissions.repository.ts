import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Permission } from './entities/permission.entity';

// Dữ liệu 1 quyền khi ghi: đủ các cột trừ `id` (Postgres tự sinh).
export type PermissionInput = Pick<
  Permission,
  'module' | 'method' | 'path' | 'name'
>;

@Injectable()
export class PermissionsRepository {
  constructor(
    @InjectRepository(Permission)
    private readonly permissions: Repository<Permission>,
  ) {}

  // Ghi danh sách quyền vào bảng: quyền mới thì thêm, quyền đã có (cùng method + path) thì cập nhật module, name.
  async upsertPermissions(rows: PermissionInput[]): Promise<void> {
    await this.permissions.upsert(rows, {
      conflictPaths: ['method', 'path'],
      // Dòng không đổi thì không ghi lại: identity khởi động mỗi lần deploy, tránh ghi lại cả bảng vô ích.
      skipUpdateIfNoValuesChanged: true,
    });
  }
}
