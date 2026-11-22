import { Module } from '@nestjs/common';
import { AdminsModule } from '../admins/admins.module';
import { UsersModule } from '../users/users.module';
import { AdminMeController, MeController } from './me.controller';
import { MeService } from './me.service';

@Module({
  imports: [UsersModule, AdminsModule],
  controllers: [MeController, AdminMeController],
  providers: [MeService],
})
export class MeModule {}
