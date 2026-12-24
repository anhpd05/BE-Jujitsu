import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';
import { AdminRoute } from '@org/guards/auth.guard';
import { ADMIN_REDEMPTIONS_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { ListRedemptionsQueryDto } from './dto/list-redemptions-query.dto';
import type { Redemption } from './entities/redemption.entity';
import { toRedemptionResponse } from './rewards.controller';
import { RewardsService } from './rewards.service';

// BTC tra mã đổi quà và đánh dấu đã trao. Quyền nằm trong danh mục @org/contracts/permissions.
@Controller('admin/redemptions')
export class AdminRedemptionsController {
  constructor(private readonly rewards: RewardsService) {}

  // Trả một trang lượt đổi (mặc định 20 dòng, mới nhất trước); có `code` thì chỉ tìm mã đó.
  @AdminRoute('REDEMPTIONS_LIST')
  @Get()
  async listRedemptions(@Query() query: ListRedemptionsQueryDto) {
    const result = await this.rewards.listRedemptions({
      page: query.page ?? 1,
      limit: query.limit ?? ADMIN_REDEMPTIONS_DEFAULT_PAGE_SIZE,
      code: query.code,
    });
    return { ...result, items: result.items.map(toAdminRedemptionResponse) };
  }

  // Đánh dấu đã trao quà cho mã, trả lượt đổi sau khi sửa; mã đã trao thì 409.
  @AdminRoute('REDEMPTIONS_DELIVER')
  @Post(':code/deliver')
  @ApiParam({ name: 'code', description: 'Mã đổi quà, dạng GQ-XXXXXXXX' })
  @HttpCode(200)
  async deliver(@Param('code') code: string) {
    return toAdminRedemptionResponse(
      await this.rewards.deliver(code.trim().toUpperCase()),
    );
  }
}

// Lượt đổi kèm fan để BTC đối chiếu người nhận.
function toAdminRedemptionResponse(redemption: Redemption) {
  return {
    ...toRedemptionResponse(redemption),
    user: {
      id: redemption.user.id,
      full_name: redemption.user.fullName,
      email: redemption.user.email,
    },
  };
}
