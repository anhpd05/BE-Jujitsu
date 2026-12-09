import { IsOptional, IsString, Length } from 'class-validator';
import { CODE_MAX_LENGTH } from '../../../common/constants';
import { PageQueryDto } from '../../../common/page-query.dto';

// Query của GET /public/athletes: phân trang, tìm theo họ tên, lọc theo mã loại hình.
export class ListPublicAthletesQueryDto extends PageQueryDto {
  /** Tìm trong họ tên, không phân biệt hoa thường */
  @IsOptional()
  @IsString()
  @Length(1, 255)
  search?: string;

  /** Mã loại hình (discipline code); chỉ lấy VĐV đã thi loại hình này */
  @IsOptional()
  @IsString()
  @Length(1, CODE_MAX_LENGTH)
  discipline?: string;
}
