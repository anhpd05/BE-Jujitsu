import { Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { CurrentUser, Public, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import type { Redemption } from './entities/redemption.entity';
import type { Reward } from './entities/reward.entity';
import { RewardsService } from './rewards.service';

// Đổi Xu lấy quà cho app fan.
@Controller()
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  // Trả danh sách quà; khách chưa đăng nhập cũng xem được.
  @Public()
  @Get('public/rewards')
  async listRewards() {
    return (await this.rewards.listRewards()).map(toRewardResponse);
  }

  // Đổi quà `id`, trả { redemption, balance }; đã đổi rồi thì trả lại lượt cũ.
  @UserRoute()
  @Post('me/rewards/:id/redeem')
  async redeem(
    @CurrentUser() user: IAuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const { redemption, balance } = await this.rewards.redeem(user.id, id);
    return { redemption: toRedemptionResponse(redemption), balance };
  }

  // Trả lịch sử đổi quà của fan, mới nhất trước.
  @UserRoute()
  @Get('me/redemptions')
  async listMyRedemptions(@CurrentUser() user: IAuthUser) {
    return (await this.rewards.listMyRedemptions(user.id)).map(
      toRedemptionResponse,
    );
  }
}

// Đổi quà sang response (snake_case).
function toRewardResponse(reward: Reward) {
  return {
    id: reward.id,
    name: reward.name,
    image_url: reward.imageUrl,
    price: reward.price,
    stock: reward.stock,
    expires_at: reward.expiresAt,
  };
}

// Đổi lượt đổi quà sang response; `price` là số Xu đã trừ lúc đổi.
export function toRedemptionResponse(redemption: Redemption) {
  return {
    code: redemption.code,
    reward_id: redemption.rewardId,
    reward_name: redemption.reward.name,
    image_url: redemption.reward.imageUrl,
    price: redemption.price,
    created_at: redemption.createdAt,
    delivered_at: redemption.deliveredAt,
  };
}
