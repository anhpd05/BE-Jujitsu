import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { ListMatchesQueryDto } from './dto/list-matches-query.dto';
import { RecordMatchResultDto } from './dto/record-match-result.dto';
import { MatchesService } from './matches.service';
import { toMatchResponse } from './matches.utils';

// CMS của BTC: danh sách trận của giải, chi tiết trận, ghi kết quả chính thức. Quyền của từng route nằm trong danh
// mục @org/contracts/permissions.
@Controller('admin')
export class AdminMatchesController {
  constructor(private readonly matches: MatchesService) {}

  // Trả trận của giải (trừ trận BYE) đã sắp theo hạng mục, vòng, vị trí; published=1 chỉ lấy hạng mục đã công bố sơ
  // đồ. Giải không có thì 404.
  @AdminRoute('MATCHES_LIST')
  @Get('events/:eventId/matches')
  async listEventMatches(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Query() query: ListMatchesQueryDto,
  ) {
    const views = await this.matches.listEventMatches(
      eventId,
      query.published === '1',
    );
    return views.map(toMatchResponse);
  }

  // Trả một trận; không có thì 404.
  @AdminRoute('MATCHES_DETAIL')
  @Get('matches/:id')
  async getMatch(@Param('id', ParseDbIdPipe) id: number) {
    return toMatchResponse(await this.matches.getMatch(id));
  }

  // Ghi hoặc sửa kết quả chính thức, người thắng vào trận kế; trả { notices } là điều BTC cần biết.
  @AdminRoute('MATCHES_RECORD_RESULT')
  @Put('matches/:id/result')
  @HttpCode(200)
  async recordResult(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: RecordMatchResultDto,
  ) {
    const notices = await this.matches.recordResult(id, {
      winCorner: dto.win_corner,
      resultType: dto.result_type ?? null,
      finishRound: dto.finish_round ?? null,
      finishTime: dto.finish_time ?? null,
      description: dto.description ?? null,
    });
    return { notices };
  }
}
