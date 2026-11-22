import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Role } from './entities/role.entity';

// Chưa có API role: module chỉ đăng ký entity Role (bảng roles, role_permissions).
// Có CRUD role thì thêm RolesRepository, controller vào đây.
@Module({
  imports: [TypeOrmModule.forFeature([Role])],
  exports: [TypeOrmModule],
})
export class RolesModule {}
