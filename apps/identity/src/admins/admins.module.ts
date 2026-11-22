import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Admin, Permission, Role } from './admin.entity';
import { AdminsService } from './admins.service';

@Module({
  imports: [TypeOrmModule.forFeature([Admin, Role, Permission])],
  providers: [AdminsService],
  exports: [AdminsService],
})
export class AdminsModule {}
