import { IsIn } from 'class-validator';
import { UPLOAD_KINDS, type UploadKind } from '../../../common/constants';

// Body của POST /admin/uploads/signature: ảnh sắp tải lên để làm gì.
export class CreateUploadSignatureDto {
  /**
   * Loại ảnh: event_poster, announcement, athlete_avatar, athlete_cccd, product, pro_event_poster, pro_fighter_photo
   * @example "event_poster"
   */
  @IsIn(UPLOAD_KINDS)
  kind!: UploadKind;
}
