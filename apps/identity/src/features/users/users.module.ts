import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { AdminUsersController } from './users.controller';
import { UsersService } from './users.service';

// Bảng users và API admin quản lý fan; export UsersService (auth gọi createUser khi đăng ký) và TypeOrmModule
// (auth inject Repository<User> để đăng nhập, đọc /me).
// REDIS_CLIENT của UsersService đến từ RedisModule (@Global) import ở app.module.
@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [AdminUsersController],
  providers: [UsersService],
  exports: [TypeOrmModule, UsersService],
})
export class UsersModule {}
