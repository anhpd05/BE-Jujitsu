import { Module } from '@nestjs/common';
import { AdminsModule } from '../admins/admins.module';
import { SessionModule } from '../session/session.module';
import { UsersModule } from '../users/users.module';
import { AdminAuthController, AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AvatarService } from './avatar.service';
import { LoginAttemptsService } from './login-attempts.service';
import { AdminMeController, MeController } from './me.controller';
import { MeService } from './me.service';

// REDIS_CLIENT (LoginAttemptsService, MeService) đến từ RedisModule (@Global) import ở app.module.
@Module({
  imports: [UsersModule, AdminsModule, SessionModule],
  controllers: [
    AuthController,
    AdminAuthController,
    MeController,
    AdminMeController,
  ],
  providers: [AuthService, AvatarService, MeService, LoginAttemptsService],
})
export class AuthModule {}
