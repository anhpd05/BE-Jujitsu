import { IsOptional, IsString, Length } from 'class-validator';
import { CODE_MAX_LENGTH } from '../../../common/constants';
import { PageQueryDto } from '../../../common/page-query.dto';

// Query của GET /public/athletes: phân trang, tìm theo họ tên hoặc tên đoàn, lọc theo mã loại hình.
export class ListPublicAthletesQueryDto extends PageQueryDto {
  /** Tìm trong họ tên và tên đoàn, không phân biệt hoa thường, có dấu hay không dấu */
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
