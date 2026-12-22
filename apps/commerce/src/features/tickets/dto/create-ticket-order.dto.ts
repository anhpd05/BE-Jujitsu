import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PG_INT_MAX,
  TICKET_MAX_GENERAL_PER_ORDER,
  TICKET_MAX_SEATED_PER_ORDER,
} from '../../../common/constants';

// Dữ liệu fan gửi khi giữ chỗ. Khu có số ghế gửi seats, khu ghế tự do gửi quantity; sai loại thì 400.
export class CreateTicketOrderDto {
  /** Id khu trong GET /public/ticket-sessions */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  zone_id!: number;

  /**
   * Mã ghế muốn mua, 1–4 ghế (khu có số ghế)
   * @example ["A1", "A2"]
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TICKET_MAX_SEATED_PER_ORDER)
  @IsString({ each: true })
  @MaxLength(4, { each: true })
  seats?: string[];

  /** Số vé, 1–6 (khu ghế tự do) */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(TICKET_MAX_GENERAL_PER_ORDER)
  quantity?: number;
}
