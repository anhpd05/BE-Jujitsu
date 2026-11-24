import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from '../roles/entities/role.entity';
import { AdminAccountsController } from './admins.controller';
import { AdminsService } from './admins.service';
import { Admin } from './entities/admin.entity';

// Bảng admins và API quản lý tài khoản admin; đăng ký Admin cùng Role, Permission (nạp kèm qua relations) và export
// TypeOrmModule để auth, roles inject được Repository<Admin>.
@Module({
  imports: [TypeOrmModule.forFeature([Admin, Role, Permission])],
  controllers: [AdminAccountsController],
  providers: [AdminsService],
  exports: [TypeOrmModule],
})
export class AdminsModule {}
