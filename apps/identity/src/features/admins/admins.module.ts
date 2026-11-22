import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from '../roles/entities/role.entity';
import { AdminsRepository } from './admins.repository';
import { Admin } from './entities/admin.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Admin, Role, Permission])],
  providers: [AdminsRepository],
  exports: [AdminsRepository],
})
export class AdminsModule {}
