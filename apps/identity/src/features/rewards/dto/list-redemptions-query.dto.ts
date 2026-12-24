import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import {
  ADMIN_REDEMPTIONS_MAX_PAGE,
  ADMIN_REDEMPTIONS_MAX_PAGE_SIZE,
} from '../../../common/constants';

// Query của GET /admin/redemptions: tìm đúng một mã, hoặc xem lần lượt từng trang.
export class ListRedemptionsQueryDto {
  /** Mã đổi quà fan đưa, vd. GQ-7KM2XPQA (không phân biệt hoa thường) */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(1, 20)
  code?: string;

  /** Trang, từ 1 (mặc định 1, tối đa 10000) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_REDEMPTIONS_MAX_PAGE)
  page?: number;

  /** Số dòng mỗi trang, 1–100 (mặc định 20) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_REDEMPTIONS_MAX_PAGE_SIZE)
  limit?: number;
}
