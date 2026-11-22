import { Module } from '@nestjs/common';
import { AdminsModule } from '../admins/admins.module';
import { LoginAttemptsModule } from '../login-attempts/login-attempts.module';
import { SessionModule } from '../session/session.module';
import { TokenModule } from '../token/token.module';
import { UsersModule } from '../users/users.module';
import { AdminAuthController, AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    UsersModule,
    AdminsModule,
    SessionModule,
    LoginAttemptsModule,
    TokenModule,
  ],
  controllers: [AuthController, AdminAuthController],
  providers: [AuthService],
})
export class AuthModule {}
