import { Transform } from 'class-transformer';
import { IsString, MaxLength, ValidateIf } from 'class-validator';
import { REMOVED_REASON_MAX_LENGTH } from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// BTC gỡ hồ sơ khỏi giải (cả đội nếu là trưởng đội); lý do hiện cho CLB trong danh sách "đã gỡ".
export class RemoveRegistrationDto {
  /**
   * Lý do gỡ, tối đa 255 ký tự; không gửi là gỡ không lý do
   * @example "Sai hạng cân"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(REMOVED_REASON_MAX_LENGTH)
  reason?: string;
}
