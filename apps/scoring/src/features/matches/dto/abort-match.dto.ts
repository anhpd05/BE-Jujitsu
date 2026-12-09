import { IsString, Length } from 'class-validator';
import { OPEN_ID_MAX_LENGTH } from '../../../common/constants';

// Body lệnh hủy mở trận.
export class AbortMatchDto {
  /**
   * Mã lần mở trận cần hủy, 1–64 ký tự
   * @example "open-20261209-0001"
   */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;
}
