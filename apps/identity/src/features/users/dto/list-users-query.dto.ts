import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import {
  ADMIN_USERS_MAX_PAGE,
  ADMIN_USERS_MAX_PAGE_SIZE,
} from '../../../common/constants';
import { ACCOUNT_STATUSES, type AccountStatus } from '../entities/user.entity';

// Query string luôn là chuỗi: "true"/"false" đổi sang boolean, chuỗi khác giữ nguyên để IsBoolean báo lỗi.
const parseBooleanQuery = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

// Query của GET /admin/users: trang, số dòng mỗi trang, tìm theo email/tên, lọc trạng thái, có lấy fan đã xóa mềm không.
export class ListUsersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_USERS_MAX_PAGE) // page quá lớn làm OFFSET vượt bigint của Postgres → lỗi 500
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_USERS_MAX_PAGE_SIZE)
  limit?: number;

  @IsOptional()
  @IsString()
  @Length(1, 254)
  search?: string;

  @IsOptional()
  @IsIn(ACCOUNT_STATUSES)
  status?: AccountStatus;

  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  include_deleted?: boolean;
}
