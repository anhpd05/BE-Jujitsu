import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { SaveWeighEntriesDto } from './dto/save-weigh-entries.dto';
import { WeighInService } from './weigh-in.service';

// CMS của BTC: cân võ sĩ theo ngày thi đấu của lịch đã công bố. Quyền của từng route nằm trong danh mục
// @org/contracts/permissions.
@Controller('admin/events/:eventId/weigh-in')
export class AdminWeighInController {
  constructor(private readonly weighIn: WeighInService) {}

  // Trả các buổi cân (mỗi ngày có sàn) kèm tiến độ; null khi giải chưa công bố lịch. Giải không có thì 404.
  @AdminRoute('WEIGH_IN_LIST')
  @Get('days')
  listDays(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return this.weighIn.listDays(eventId);
  }

  // Trả một buổi cân: tóm tắt và mọi góc của các trận trong ngày. Lịch chưa công bố 409, ngày không có sàn 404.
  @AdminRoute('WEIGH_IN_DETAIL')
  @Get('days/:day')
  getDay(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Param('day', ParseDbIdPipe) day: number,
  ) {
    return this.weighIn.getDay(eventId, day);
  }

  // Ghi các dòng cân vừa sửa (autosave); dòng đã chốt thì 409 WEIGH_COMMITTED.
  @AdminRoute('WEIGH_IN_SAVE')
  @Patch('days/:day/entries')
  @HttpCode(204)
  async saveEntries(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Param('day', ParseDbIdPipe) day: number,
    @Body() dto: SaveWeighEntriesDto,
  ): Promise<void> {
    await this.weighIn.saveEntries(eventId, day, dto.entries);
  }

  // Chốt cân một buổi: góc rớt xử thua WO vào trận và sơ đồ; trả { held } là số trận còn giữ chờ.
  @AdminRoute('WEIGH_IN_COMMIT')
  @Post('days/:day/commit')
  @HttpCode(200)
  commitDay(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Param('day', ParseDbIdPipe) day: number,
  ) {
    return this.weighIn.commitDay(eventId, day);
  }
}
