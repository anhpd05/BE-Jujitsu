import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { findMatch, nextInQueue, toMatCards } from './day-package.mapper';
import { DayPackageStore } from './day-package.store';
import { MatchParamsDto } from './dto/match-params.dto';
import { MatsQueryDto } from './dto/mats-query.dto';
import type { IMatCard, IVenueContext, IVenueMatch } from './venue-dto.types';

// Màn chọn sàn và thông tin trận cho FE, đọc từ gói ngày trong Redis. Không cần đăng nhập (chỉ dữ liệu lịch công khai).
// Route trả "có thể null" dùng @Res() và res.json: Nest đổi giá trị null thành body rỗng, FE (axios) sẽ nhận "" chứ
// không phải null.
@Controller()
export class MatsController {
  constructor(private readonly dayPackageStore: DayPackageStore) {}

  // Giải và ngày của gói đang giữ, để màn chọn sàn không phải hỏi cloud (mất Internet vẫn mở được). Chưa có gói →
  // JSON null.
  @Get('context')
  async getContext(@Res() res: Response): Promise<void> {
    const dayPackage = await this.dayPackageStore.get();
    const context: IVenueContext | null = dayPackage && {
      eventId: String(dayPackage.event_id),
      eventName: dayPackage.event_name,
      day: dayPackage.day,
      date: dayPackage.date,
      publishedAt: dayPackage.published_at,
    };
    res.json(context);
  }

  // Thẻ các sàn của giải/ngày. Chưa có gói hoặc gói đang giữ là giải/ngày khác → mảng rỗng.
  @Get('mats')
  async listMats(@Query() query: MatsQueryDto): Promise<IMatCard[]> {
    const dayPackage = await this.dayPackageStore.get();
    const isRequestedDay =
      dayPackage !== null &&
      String(dayPackage.event_id) === query.eventId &&
      dayPackage.day === query.day;
    if (!isRequestedDay) return [];
    return toMatCards(dayPackage, await this.dayPackageStore.currentMatchId());
  }

  // Id trận laptop đang chấm, chưa mở trận nào thì JSON null.
  @Get('mats/current')
  async getCurrentMatchId(@Res() res: Response): Promise<void> {
    const currentId = await this.dayPackageStore.currentMatchId();
    res.json(currentId === null ? null : String(currentId));
  }

  // Một trận trong gói ngày. Chưa có gói hoặc gói không có trận → 404 MATCH_NOT_IN_DAY_PACKAGE.
  @Get('matches/:id')
  async getMatch(@Param() params: MatchParamsDto): Promise<IVenueMatch> {
    const dayPackage = await this.dayPackageStore.get();
    const match = dayPackage && findMatch(dayPackage, params.id);
    if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');
    return match;
  }

  // Trận mở được (SCHEDULED, đủ hai góc) kế sau trận :id trong cùng sàn, đúng trận `next_match` sẽ mở; hết hàng thì
  // JSON null. Trận :id không có → 404 như getMatch.
  @Get('matches/:id/next')
  async getNextMatch(
    @Param() params: MatchParamsDto,
    @Res() res: Response,
  ): Promise<void> {
    const dayPackage = await this.dayPackageStore.get();
    if (!dayPackage || !findMatch(dayPackage, params.id))
      throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');
    res.json(nextInQueue(dayPackage, params.id));
  }
}
