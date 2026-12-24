import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsISO8601,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import {
  NAME_MAX_LENGTH,
  TICKET_SHORT_TEXT_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import { TICKET_ZONE_CODES } from '../entities/ticket-zone.entity';
import { TicketZoneInputDto } from './ticket-zone-input.dto';

// Dữ liệu admin gửi khi mở bán một buổi thi đấu, kèm các khu.
export class CreateTicketSessionDto {
  /** @example "Giải vô địch Jujitsu Quốc gia 2026" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  event_name!: string;

  /** @example "Chung kết Newaza NoGi" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  name!: string;

  /** @example "Chung kết NoGi" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, TICKET_SHORT_TEXT_MAX_LENGTH)
  short_name!: string;

  /** @example "Cung thể thao Tiên Sơn · Đà Nẵng" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  venue!: string;

  /** @example "Cổng 3" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, TICKET_SHORT_TEXT_MAX_LENGTH)
  gate!: string;

  /**
   * Giờ mở cửa, không sau giờ bắt đầu
   * @example "2026-12-26T18:45:00+07:00"
   */
  @IsISO8601({ strict: true })
  doors_open_at!: string;

  /**
   * Giờ bắt đầu, phải ở tương lai; tới giờ này thì ngừng bán
   * @example "2026-12-26T19:30:00+07:00"
   */
  @IsISO8601({ strict: true })
  starts_at!: string;

  /** Các khu, mỗi mã khu một lần */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TICKET_ZONE_CODES.length)
  @ArrayUnique((zone: TicketZoneInputDto) => zone.code)
  @ValidateNested({ each: true })
  @Type(() => TicketZoneInputDto)
  zones!: TicketZoneInputDto[];
}
