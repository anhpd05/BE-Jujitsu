import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Registration } from './entities/registration.entity';

// Hồ sơ đăng ký VĐV vào hạng mục. Hiện chỉ đăng ký entity để app nạp được quan hệ Category/Athlete.registrations;
// service, controller thêm sau. Export TypeOrmModule để brackets inject Repository<Registration>.
@Module({
  imports: [TypeOrmModule.forFeature([Registration])],
  exports: [TypeOrmModule],
})
export class RegistrationsModule {}
