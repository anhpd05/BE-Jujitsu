import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { VENUE_KEY_HEADER } from '../../common/constants';
import { AbortMatchDto } from './dto/abort-match.dto';
import { DayPackageQueryDto } from './dto/day-package-query.dto';
import { FinishMatchDto } from './dto/finish-match.dto';
import { MatchParamsDto } from './dto/match-params.dto';
import { MatchRoundParamsDto } from './dto/match-round-params.dto';
import { OpenMatchDto } from './dto/open-match.dto';
import { SaveRoundDto } from './dto/save-round.dto';
import { ScoreLookupParamsDto } from './dto/score-lookup-params.dto';
import { ScoreLookupQueryDto } from './dto/score-lookup-query.dto';
import { MatchVisibilityService } from './match-visibility.service';
import { MatchesService } from './matches.service';
import type { IPublicScore } from './types/matches.types';
import { VenueApiKeyGuard } from './venue-api-key.guard';

// Kênh V: laptop tại sân gọi qua gateway, xác thực bằng header x-venue-key (không dùng JWT).
// @Public cho guard JWT toàn app đi qua, rồi VenueApiKeyGuard kiểm khóa.
// 4xx: lỗi nghiệp vụ, sân không gửi lại. 502: lệch hợp đồng. 5xx khác: sân gửi lại đúng lệnh.
@ApiTags('venue')
@ApiHeader({ name: VENUE_KEY_HEADER, required: true })
@Public()
@UseGuards(VenueApiKeyGuard)
@Controller('venue')
export class VenueMatchesController {
  constructor(private readonly matches: MatchesService) {}

  // Lấy gói ngày thi đấu từ competition (S1), trả nguyên gói.
  @Get('day-package')
  dayPackage(@Query() query: DayPackageQueryDto) {
    return this.matches.getDayPackage(query.eventId, query.day);
  }

  // Mở trận: competition chuyển trận sang FIGHTING (S1) rồi mới ghi hồ sơ vào Mongo.
  @ApiResponse({
    status: 409,
    description:
      'MATCH_ALREADY_FINISHED hoặc STALE_OPEN_ID: trận đã xong hoặc mã mở trận cũ',
  })
  @ApiResponse({
    status: 503,
    description:
      'COMPETITION_UNAVAILABLE (competition không trả lời) hoặc COMPETITION_CIRCUIT_OPEN (mạch đang mở, từ chối ngay); sân gửi lại',
  })
  @ApiResponse({
    status: 504,
    description: 'COMPETITION_TIMEOUT: competition quá 3 giây, sân gửi lại',
  })
  @Post('matches/:id/open')
  @HttpCode(200)
  open(@Param() params: MatchParamsDto, @Body() dto: OpenMatchDto) {
    return this.matches.open(params.id, dto);
  }

  // Hủy mở trận: competition hủy (S1) rồi xóa phiếu của lần mở đó ở Mongo.
  @Post('matches/:id/abort')
  @HttpCode(200)
  abort(@Param() params: MatchParamsDto, @Body() dto: AbortMatchDto) {
    return this.matches.abort(params.id, dto);
  }

  // Lưu phiếu đã duyệt của một hiệp vào Mongo (không gọi competition); gửi lại thì ghi đè.
  @Put('matches/:id/rounds/:round')
  async saveRound(
    @Param() params: MatchRoundParamsDto,
    @Body() dto: SaveRoundDto,
  ) {
    await this.matches.saveRound(params.id, params.round, dto);
    return {
      matchId: params.id,
      round: params.round,
      judges: dto.judges.length,
    };
  }

  // Chốt trận: lưu kết quả vào Mongo rồi gửi E1; 200 khi RabbitMQ đã xác nhận, 503 thì sân gửi lại.
  @ApiResponse({
    status: 409,
    description:
      'STALE_OPEN_ID hoặc RESULT_ALREADY_RECORDED: mã mở trận cũ hoặc đã chốt kết quả khác',
  })
  @ApiResponse({
    status: 503,
    description:
      'BROKER_UNAVAILABLE: RabbitMQ chưa xác nhận tin E1, sân gửi lại',
  })
  @Post('matches/:id/finish') //
  @HttpCode(200)
  async finish(@Param() params: MatchParamsDto, @Body() dto: FinishMatchDto) {
    await this.matches.finish(params.id, dto);
    return { matchId: params.id, openId: dto.openId }; // venue sẽ dựa vào đây kiểm matchId và openId để xác nhận trận vừa chốt là đúng trận đang mở trên màn hình.
  }
}

// App khán giả, không cần đăng nhập: điểm hiện tại của một trận. Điểm mới được đẩy qua Socket.IO (scores.gateway.ts).
@ApiTags('public')
@Public()
@Controller('public')
export class PublicMatchScoresController {
  constructor(
    private readonly matches: MatchesService,
    private readonly visibility: MatchVisibilityService,
  ) {}

  @ApiResponse({
    status: 404,
    description:
      'MATCH_NOT_FOUND: trận không có, hoặc không nằm trên lịch công khai',
  })
  @ApiResponse({
    status: 503,
    description:
      'COMPETITION_UNAVAILABLE: tạm chưa kiểm được quyền xem, thử lại',
  })
  @Get('matches/:id/score')
  async score(@Param() params: MatchParamsDto): Promise<IPublicScore> {
    // Hỏi quyền sau khi đọc: Mongo đọc chậm thì vẫn theo câu trả lời còn hạn lúc gửi.
    const score = await this.matches.getPublicScore(params.id);
    // Trận bị ẩn trả giống hệt trận không có, không lộ giải ẩn có tồn tại.
    if (!(await this.visibility.isPublic(params.id)))
      throw new NotFoundException('MATCH_NOT_FOUND');
    return score;
  }
}

// CMS của BTC: tra phiếu điểm từng giám định theo hiệp. Quyền MATCH_SCORES_VIEW trong danh mục @org/contracts/permissions.
@ApiTags('admin')
@Controller('admin')
export class AdminMatchScoresController {
  constructor(private readonly matches: MatchesService) {}

  // Trận chưa từng mở ở sân, hoặc số trận sai dạng → { state: 'notfound' } (200), FE hiện câu báo.
  @AdminRoute('MATCH_SCORES_VIEW')
  @Get('events/:eventId/scores')
  lookup(
    @Param() params: ScoreLookupParamsDto,
    @Query() query: ScoreLookupQueryDto,
  ) {
    return this.matches.lookupScores(params.eventId, query.bout);
  }

  // Toàn bộ phiếu điểm của một ngày đã công bố, cho file xuất "Lịch sử điểm". Hai tham số đường dẫn kiểm như gói ngày.
  @AdminRoute('MATCH_SCORES_EXPORT')
  @Get('events/:eventId/scores/days/:day')
  dayScores(@Param() params: DayPackageQueryDto) {
    return this.matches.getDayScores(params.eventId, params.day);
  }
}
