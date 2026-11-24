import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminsModule } from '../admins/admins.module';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from './entities/role.entity';
import { AdminRolesController } from './roles.controller';
import { RolesService } from './roles.service';

// Role và quyền của role; Admin (đếm admin giữ role, xóa cache hồ sơ) lấy từ AdminsModule.
@Module({
  imports: [TypeOrmModule.forFeature([Role, Permission]), AdminsModule],
  controllers: [AdminRolesController],
  providers: [RolesService],
  exports: [TypeOrmModule],
})
export class RolesModule {}
