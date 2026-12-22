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
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import {
  ANNOUNCEMENT_TYPES,
  type AnnouncementType,
} from '../schemas/announcement.schema';

// Dữ liệu sửa thông báo: chỉ gửi trường cần đổi (gồm ẩn/hiện và vị trí); không gửi trường nào thì service trả 400
// EMPTY_UPDATE. Sửa không tự gửi lại thông báo đẩy: muốn gửi thì gọi POST /admin/announcements/:id/push.
export class UpdateAnnouncementDto {
  /** Loại mới: SCHEDULE, RESULT, GENERAL, RULE */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(ANNOUNCEMENT_TYPES)
  type?: AnnouncementType;

  /**
   * Tiêu đề mới, 1–200 ký tự
   * @example "Lịch cân ngày 14/03 (đã đổi giờ)"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, ANNOUNCEMENT_TITLE_MAX_LENGTH)
  title?: string;

  /** Nội dung chữ mới, tối đa 5000 ký tự */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(ANNOUNCEMENT_BODY_MAX_LENGTH)
  body?: string;

  /** Địa chỉ ảnh mới; null là gỡ ảnh */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  image_url?: string | null;

  /**
   * Id VĐV gắn với thông báo; null là không gắn
   * @example 12
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id?: number | null;

  /**
   * Id trận gắn với thông báo, phải thuộc giải của thông báo; null là không gắn
   * @example 351
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  match_id?: number | null;

  /** true = hiện cho fan, false = ẩn */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_visible?: boolean;

  /**
   * Vị trí hiển thị mới tính từ 1 (lớn hơn số thông báo thì xếp cuối)
   * @example 2
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  position?: number;
}
