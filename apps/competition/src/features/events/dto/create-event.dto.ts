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

// Dữ liệu BTC gửi khi tạo giải; chỉ `name`, `start_time` bắt buộc.
// ValidateIf thay cho @IsOptional: @IsOptional cho null lọt qua, ghi null vào cột NOT NULL sẽ thành lỗi 500.
// Trường cho phép null (poster_url, mốc đăng ký) thì ValidateIf bỏ qua cả undefined và null.
// Mọi mốc giờ nên gửi kèm múi giờ (vd. +07:00 hoặc Z); thiếu thì server hiểu theo múi giờ của máy chủ.
export class CreateEventDto {
  /**
   * Tên giải, 1–255 ký tự; không trùng giải chưa xóa
   * @example "Giải Vô địch Jujitsu Quốc gia 2027"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /**
   * Giờ bắt đầu, dạng ISO 8601
   * @example "2027-03-14T08:00:00+07:00"
   */
  @IsISO8601()
  start_time!: string;

  /**
   * Tên địa điểm, tối đa 255 ký tự
   * @example "Nhà thi đấu Phú Thọ"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  location_name?: string;

  /**
   * Địa chỉ
   * @example "1 Lữ Gia, Quận 11, TP.HCM"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  location_address?: string;

  /**
   * Địa chỉ ảnh poster, tối đa 500 ký tự; chưa có endpoint upload nên chỉ lưu chuỗi
   * @example "https://example.vn/poster.jpg"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  poster_url?: string | null;

  /** Trạng thái: UPCOMING (sắp diễn ra, mặc định), LIVE (đang diễn ra), ENDED (đã kết thúc) */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(EVENT_STATUSES)
  status?: EventStatus;

  /** Hiện trên trang công khai của fan (mặc định true); false là ẩn */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_public?: boolean;

  /**
   * Giờ mở đăng ký, dạng ISO 8601; không gửi hoặc null là không giới hạn
   * @example "2027-01-10T08:00:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  registration_open_at?: string | null;

  /**
   * Giờ đóng đăng ký, dạng ISO 8601, phải sau giờ mở; không gửi hoặc null là không giới hạn
   * @example "2027-03-10T23:59:00+07:00"
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601()
  registration_close_at?: string | null;
}
