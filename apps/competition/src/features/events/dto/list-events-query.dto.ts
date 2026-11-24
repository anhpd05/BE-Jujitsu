import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { PageQueryDto } from '../../../common/page-query.dto';
import { parseBooleanQuery } from '../../../common/validators';
import { EVENT_STATUSES, type EventStatus } from '../entities/event.entity';

// Query của GET /admin/events: phân trang, tìm theo tên giải, lọc trạng thái và ẩn/hiện.
export class ListEventsQueryDto extends PageQueryDto {
  /** Tìm trong tên giải, không phân biệt hoa thường */
  @IsOptional()
  @IsString()
  @Length(1, 255)
  search?: string;

  /** Lọc theo trạng thái: UPCOMING, LIVE hoặc ENDED */
  @IsOptional()
  @IsIn(EVENT_STATUSES)
  status?: EventStatus;

  /** true chỉ lấy giải đang hiện công khai, false chỉ lấy giải đang ẩn */
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  is_public?: boolean;
}
