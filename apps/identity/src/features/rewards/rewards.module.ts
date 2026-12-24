import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminRedemptionsController } from './admin-redemptions.controller';
import { Redemption } from './entities/redemption.entity';
import { Reward } from './entities/reward.entity';
import { RewardsController } from './rewards.controller';
import { RewardsService } from './rewards.service';

// Đổi Xu lấy quà: app fan xem và đổi, BTC tra mã và đánh dấu đã trao.
@Module({
  imports: [TypeOrmModule.forFeature([Reward, Redemption])],
  controllers: [RewardsController, AdminRedemptionsController],
  providers: [RewardsService],
})
export class RewardsModule {}
