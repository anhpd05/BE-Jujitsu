import { IsIn, IsOptional } from 'class-validator';

// Query của GET /admin/events/:eventId/matches.
export class ListMatchesQueryDto {
  /** 1 chỉ lấy trận của hạng mục đã công bố sơ đồ; không gửi là mọi hạng mục */
  @IsOptional()
  @IsIn(['1'])
  published?: '1';
}
