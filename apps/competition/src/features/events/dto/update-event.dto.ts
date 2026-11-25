import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  IMAGE_URL_MAX_LENGTH,
  NAME_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { EVENT_STATUSES, type EventStatus } from '../entities/event.entity';

// Trường BTC được sửa trên giải, gồm status (kết thúc giải) và is_public (ẩn/hiện); không gửi trường nào thì service
// trả 400 EMPTY_UPDATE. null chỉ hợp lệ với poster_url và 2 mốc đăng ký (xóa giá trị).
export class UpdateEventDto {
  /**
   * Tên giải mới, 1–255 ký tự
   * @example "Giải Vô địch Jujitsu Quốc gia 2027"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name?: string;

  /**
   * Giờ bắt đầu mới, dạng ISO 8601
   * @example "2027-03-14T08:00:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsISO8601()
  start_time?: string;

  /**
   * Tên địa điểm mới, tối đa 255 ký tự
   * @example "Nhà thi đấu Phú Thọ"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  location_name?: string;

  /**
   * Địa chỉ mới
   * @example "1 Lữ Gia, Quận 11, TP.HCM"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  location_address?: string;

  /**
   * Địa chỉ ảnh poster mới; null là xóa poster
   * @example "https://example.vn/poster.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  poster_url?: string | null;

  /** Trạng thái mới: UPCOMING, LIVE hoặc ENDED (ENDED là kết thúc giải) */
  // Không đặt @example: mẫu ENDED làm Execute trên Swagger kết thúc luôn giải.
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(EVENT_STATUSES)
  status?: EventStatus;

  /** Hiện (true) hoặc ẩn (false) giải trên trang công khai của fan */
  // Không đặt @example: mẫu false làm Execute trên Swagger ẩn luôn giải.
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_public?: boolean;

  /**
   * Giờ mở đăng ký mới, dạng ISO 8601; null là không giới hạn
   * @example "2027-01-10T08:00:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  registration_open_at?: string | null;

  /**
   * Giờ đóng đăng ký mới, dạng ISO 8601, phải sau giờ mở; null là không giới hạn
   * @example "2027-03-10T23:59:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  registration_close_at?: string | null;
}
