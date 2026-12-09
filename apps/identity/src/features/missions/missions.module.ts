import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoinTransaction } from './entities/coin-transaction.entity';
import { LoginStreak } from './entities/login-streak.entity';
import { Mission } from './entities/mission.entity';
import { UserMission } from './entities/user-mission.entity';
import { MeMissionsController } from './me-missions.controller';
import {
  AdminMissionsController,
  AdminUserWalletController,
} from './missions.controller';
import { MissionsService } from './missions.service';
import { MyMissionsService } from './my-missions.service';

// Nhiệm vụ & Xu cho app fan và CMS. REDIS_CLIENT (giới hạn báo tiến độ) đến từ RedisModule (@Global) ở app.module.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Mission,
      UserMission,
      CoinTransaction,
      LoginStreak,
    ]),
  ],
  controllers: [
    AdminMissionsController,
    AdminUserWalletController,
    MeMissionsController,
  ],
  providers: [MissionsService, MyMissionsService],
})
export class MissionsModule {}
