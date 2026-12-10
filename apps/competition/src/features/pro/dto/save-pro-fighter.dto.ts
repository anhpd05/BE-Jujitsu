import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PRO_MAX_RANK,
  PRO_MAX_RECORD,
  PRO_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { FIGHTER_CORNERS, type FighterCorner } from '../types/pro.types';

// Toàn bộ hồ sơ võ sĩ PRO; dùng cho cả thêm và sửa. win/loss/draw là thành tích TỔNG (gồm kết quả trên thẻ đấu).
export class SaveProFighterDto {
  /**
   * Họ tên
   * @example "Trần Văn Nam"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  full_name!: string;

  /**
   * Biệt danh; null = không có
   * @example "The Python"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(PRO_SHORT_TEXT_MAX_LENGTH)
  nickname!: string | null;

  /**
   * Hạng cân
   * @example "66kg"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, PRO_SHORT_TEXT_MAX_LENGTH)
  division!: string;

  /**
   * Đơn vị viết tắt
   * @example "HCM"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, PRO_SHORT_TEXT_MAX_LENGTH)
  unit!: string;

  /**
   * Màu thẻ: RED hoặc BLUE
   * @example "RED"
   */
  @IsIn(FIGHTER_CORNERS)
  corner!: FighterCorner;

  /**
   * Hạng hiện tại; null = chưa xếp hạng
   * @example 1
   */
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(PRO_MAX_RANK)
  rank!: number | null;

  /**
   * Tổng số trận thắng
   * @example 12
   */
  @IsInt()
  @Min(0)
  @Max(PRO_MAX_RECORD)
  win!: number;

  /**
   * Tổng số trận thua
   * @example 2
   */
  @IsInt()
  @Min(0)
  @Max(PRO_MAX_RECORD)
  loss!: number;

  /**
   * Tổng số trận hòa
   * @example 0
   */
  @IsInt()
  @Min(0)
  @Max(PRO_MAX_RECORD)
  draw!: number;

  /** Đang thi đấu */
  @IsBoolean()
  is_active!: boolean;

  /**
   * URL ảnh võ sĩ, tối đa 500 ký tự; không gửi = giữ ảnh cũ, null = gỡ ảnh
   * @example "https://res.cloudinary.com/demo/image/upload/v1/vimma/pro/fighters/nam.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  photo_url?: string | null;
}
