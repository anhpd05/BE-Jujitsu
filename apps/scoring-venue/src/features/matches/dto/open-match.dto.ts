import { IsString, Length } from 'class-validator';
import { OPEN_ID_MAX_LENGTH } from '../../../common/constants';

// Body POST /matches/:id/open.
export class OpenMatchDto {
  /** Mã lần mở trận do FE sinh, 1–64 ký tự; venue gửi nguyên lên writer trong lệnh open. */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;
}
