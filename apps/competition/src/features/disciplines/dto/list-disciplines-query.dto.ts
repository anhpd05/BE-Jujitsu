import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { parseBooleanQuery } from '../../../common/validators';

// Query của GET /admin/disciplines: lọc theo trạng thái bật/tắt (không gửi thì lấy cả hai).
export class ListDisciplinesQueryDto {
  /** true chỉ lấy loại hình đang dùng, false chỉ lấy loại hình đã tắt */
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  is_active?: boolean;
}
