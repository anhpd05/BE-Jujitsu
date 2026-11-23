import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from '../roles/entities/role.entity';
import { Admin } from './entities/admin.entity';

// Đăng ký Admin cùng Role, Permission (nạp kèm qua relations); export để auth inject được Repository<Admin>.
@Module({
  imports: [TypeOrmModule.forFeature([Admin, Role, Permission])],
  exports: [TypeOrmModule],
})
export class AdminsModule {}
