import { Transform } from 'class-transformer';
import {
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
  NAME_MAX_LENGTH,
  PRICE_MAX_VND,
  TICKET_MAX_SEAT_ROWS,
  TICKET_SHORT_TEXT_MAX_LENGTH,
  TICKET_ZONE_MAX_CAPACITY,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';
import {
  TICKET_ZONE_CODES,
  type TicketZoneCode,
} from '../entities/ticket-zone.entity';

// Một khu khi tạo buổi bán vé: gửi seat_rows (khu có số ghế) hoặc capacity (khu ghế tự do), không gửi cả hai.
export class TicketZoneInputDto {
  /** Vị trí trên sơ đồ khán đài: VIP, A, B, C */
  @IsIn(TICKET_ZONE_CODES)
  code!: TicketZoneCode;

  /** @example "Khán đài A" */
  @Transform(trimStringField)
  @IsString()
  @Length(1, TICKET_SHORT_TEXT_MAX_LENGTH)
  name!: string;

  /** @example "Chính diện thảm 1" */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  note?: string;

  /**
   * Giá một vé (VND)
   * @example 250000
   */
  @IsInt()
  @Min(0)
  @Max(PRICE_MAX_VND)
  price!: number;

  /** Số hàng ghế, mỗi hàng 8 ghế */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(TICKET_MAX_SEAT_ROWS)
  seat_rows?: number;

  /** Số chỗ của khu ghế tự do */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(TICKET_ZONE_MAX_CAPACITY)
  capacity?: number;
}
