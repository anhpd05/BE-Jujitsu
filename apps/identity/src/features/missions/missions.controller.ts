import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { SaveMissionDto } from './dto/save-mission.dto';
import type { Mission } from './entities/mission.entity';
import { MissionsService } from './missions.service';
import { MyMissionsService } from './my-missions.service';

// CMS quản lý nhiệm vụ. Quyền nằm trong danh mục @org/contracts/permissions.
@Controller('admin/missions')
export class AdminMissionsController {
  constructor(private readonly missions: MissionsService) {}

  // Trả mọi nhiệm vụ theo thứ tự hiển thị.
  @AdminRoute('MISSIONS_LIST')
  @Get()
  async listMissions() {
    return (await this.missions.listMissions()).map(toMissionResponse);
  }

  // Thêm nhiệm vụ, trả nhiệm vụ vừa tạo (201); mã trùng thì 409.
  @AdminRoute('MISSIONS_CREATE')
  @Post()
  async createMission(@Body() dto: SaveMissionDto) {
    return toMissionResponse(await this.missions.createMission(dto));
  }

  // Sửa nhiệm vụ (không đổi mã), trả bản sau khi sửa.
  @AdminRoute('MISSIONS_UPDATE')
  @Patch(':id')
  async updateMission(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveMissionDto,
  ) {
    return toMissionResponse(await this.missions.updateMission(id, dto));
  }

  // Xóa mềm nhiệm vụ (204); đã có fan nhận thưởng thì 409 MISSION_IN_USE.
  @AdminRoute('MISSIONS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteMission(@Param('id', ParseIntPipe) id: number) {
    await this.missions.deleteMission(id);
  }
}

// CMS xem ví Xu của một fan.
@Controller('admin/users')
export class AdminUserWalletController {
  constructor(private readonly myMissions: MyMissionsService) {}

  // Trả số dư Xu và các giao dịch gần nhất của fan `id`.
  @AdminRoute('USERS_WALLET_VIEW')
  @Get(':id/wallet')
  async getWallet(@Param('id') id: string) {
    return toWalletResponse(await this.myMissions.getWallet(id));
  }
}

// Đổi nhiệm vụ sang response (snake_case).
export function toMissionResponse(mission: Mission) {
  return {
    id: mission.id,
    code: mission.code,
    title: mission.title,
    icon: mission.icon,
    reward: mission.reward,
    target: mission.target,
    period: mission.period,
    action: mission.action,
    tracking: mission.tracking,
    display_order: mission.displayOrder,
    is_active: mission.isActive,
  };
}

// Đổi ví sang response.
export function toWalletResponse(
  wallet: Awaited<ReturnType<MyMissionsService['getWallet']>>,
) {
  return {
    balance: wallet.balance,
    recent: wallet.recent.map((t) => ({
      amount: t.amount,
      reason: t.reason,
      ref: t.ref,
      created_at: t.createdAt,
    })),
  };
}
