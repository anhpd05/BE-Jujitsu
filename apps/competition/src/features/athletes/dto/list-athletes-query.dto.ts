import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';
import { PageQueryDto } from '../../../common/page-query.dto';
import { parseBooleanQuery } from '../../../common/validators';

// Query của GET /admin/athletes: phân trang, lọc theo CLB, tìm theo họ tên hoặc CCCD, lọc trạng thái hoạt động.
export class ListAthletesQueryDto extends PageQueryDto {
  /** Chỉ lấy VĐV của CLB có id này */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  club_id?: number;

  /** Tìm trong họ tên hoặc số CCCD, không phân biệt hoa thường */
  @IsOptional()
  @IsString()
  @Length(1, 255)
  search?: string;

  /** true chỉ lấy VĐV đang hoạt động, false chỉ lấy VĐV ngừng hoạt động */
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  is_active?: boolean;
}
