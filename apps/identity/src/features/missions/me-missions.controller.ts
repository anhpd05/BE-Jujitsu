import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { STREAK_REWARDS } from '../../common/constants';
import { ListMyMissionsQueryDto } from './dto/list-my-missions-query.dto';
import { MissionProgressDto } from './dto/mission-progress.dto';
import { toMissionResponse, toWalletResponse } from './missions.controller';
import { MyMissionsService, periodResetsAt } from './my-missions.service';
import type { IMyMission } from './types/missions.types';

// Nhiệm vụ, ví Xu, chuỗi đăng nhập của fan đang đăng nhập (app). Xu chỉ để hiển thị, không đổi được gì.
@Controller('me')
export class MeMissionsController {
  constructor(private readonly myMissions: MyMissionsService) {}

  // Trả nhiệm vụ của kỳ (mặc định DAILY) kèm tiến độ, lúc kỳ kết thúc, số nhiệm vụ đã nhận / tổng của kỳ và của cả
  // tuần (week_done / week_total).
  @UserRoute()
  @Get('missions')
  async listMyMissions(
    @CurrentUser() user: IAuthUser,
    @Query() query: ListMyMissionsQueryDto,
  ) {
    const period = query.period ?? 'DAILY';
    const items = await this.myMissions.listMyMissions(user.id, period);
    const week = await this.myMissions.getWeekSummary(user.id);
    return {
      period,
      resets_at: periodResetsAt(period, new Date()),
      done: items.filter((i) => i.status === 'CLAIMED').length,
      total: items.length,
      week_done: week.done,
      week_total: week.total,
      items: items.map(toMyMissionResponse),
    };
  }

  // Báo đã làm một lần nhiệm vụ `code` với `ref`; trả nhiệm vụ sau khi cộng.
  @UserRoute()
  @Post('missions/:code/progress')
  async reportProgress(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
    @Body() dto: MissionProgressDto,
  ) {
    return toMyMissionResponse(
      await this.myMissions.reportProgress(user.id, code, dto.ref),
    );
  }

  // Nhận thưởng nhiệm vụ `code`; trả { reward, balance }.
  @UserRoute()
  @Post('missions/:code/claim')
  claimMission(@CurrentUser() user: IAuthUser, @Param('code') code: string) {
    return this.myMissions.claimMission(user.id, code);
  }

  // Trả số dư Xu và giao dịch gần nhất.
  @UserRoute()
  @Get('wallet')
  async getWallet(@CurrentUser() user: IAuthUser) {
    return toWalletResponse(await this.myMissions.getWallet(user.id));
  }

  // Trả chuỗi đăng nhập: số ngày đã nhận (0..7), hôm nay đã nhận chưa, Xu từng ngày.
  @UserRoute()
  @Get('streak')
  async getStreak(@CurrentUser() user: IAuthUser) {
    const state = await this.myMissions.getStreak(user.id);
    return {
      day: state.day,
      claimed_today: state.claimedToday,
      rewards: STREAK_REWARDS,
    };
  }

  // Nhận thưởng chuỗi hôm nay; trả { reward, day }.
  @UserRoute()
  @Post('streak/claim')
  claimStreak(@CurrentUser() user: IAuthUser) {
    return this.myMissions.claimStreak(user.id);
  }
}

// Nhiệm vụ kèm tiến độ của fan.
function toMyMissionResponse({ mission, progress, status }: IMyMission) {
  return { ...toMissionResponse(mission), progress, status };
}
