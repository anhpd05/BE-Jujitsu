import { Transform } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { PG_INT_MAX, TICKET_CODE_LENGTH } from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Nhân viên quét QR ở cổng của một buổi.
export class CheckInTicketDto {
  /** Buổi đang soát vé; vé của buổi khác bị từ chối */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  session_id!: number;

  /**
   * Nội dung quét được từ QR
   * @example "VJ-ABCDEFGH23456789"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, TICKET_CODE_LENGTH)
  code!: string;
}
