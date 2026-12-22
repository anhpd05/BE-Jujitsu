import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PG_INT_MAX,
  VIDEO_CATEGORY_MAX_LENGTH,
} from '../../../common/constants';
import { PageQueryDto } from '../../../common/page-query.dto';
import { parseBooleanQuery, trimStringField } from '../../../common/validators';

// Bộ lọc thư viện video công khai; gửi nhiều điều kiện thì video phải khớp tất cả.
export class ListPublicVideosQueryDto extends PageQueryDto {
  /**
   * Chỉ lấy video gắn giải này (giải ẩn hoặc không có thì danh sách rỗng)
   * @example 41
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  event_id?: number;

  /**
   * Chỉ lấy video gắn VĐV này
   * @example 12
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id?: number;

  /**
   * Chỉ lấy video của nhóm này (khớp đúng tên nhóm)
   * @example "Highlight"
   */
  @IsOptional()
  @Transform(trimStringField)
  @IsString()
  @MaxLength(VIDEO_CATEGORY_MAX_LENGTH)
  category?: string;

  /** true chỉ lấy video nổi bật, false chỉ lấy video thường */
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  featured?: boolean;
}
