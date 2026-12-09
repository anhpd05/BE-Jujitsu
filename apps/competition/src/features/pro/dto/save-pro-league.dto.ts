import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, Length } from 'class-validator';
import {
  NAME_MAX_LENGTH,
  PRO_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { LEAGUE_KINDS, type LeagueKind } from '../types/pro.types';

// Toàn bộ trường của một hệ thống giải; dùng cho cả thêm (POST) và sửa (PATCH ghi đè đủ trường, form CMS gửi đủ).
export class SaveProLeagueDto {
  /**
   * Tên hệ thống giải
   * @example "VIMMA Pro League"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Loại: PRO_EVENT, PRO_ROAD, AMATEUR_MULTI, AMATEUR_REGION
   * @example "PRO_EVENT"
   */
  @IsIn(LEAGUE_KINDS)
  kind!: LeagueKind;

  /**
   * Mùa giải
   * @example "Mùa 2026"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, PRO_SHORT_TEXT_MAX_LENGTH)
  season!: string;

  /** Đang hoạt động */
  @IsBoolean()
  is_active!: boolean;
}
