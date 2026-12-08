import { Transform } from 'class-transformer';
import { IsString, Length, ValidateIf } from 'class-validator';
import { NOTE_MAX_LENGTH } from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Ghi chú kèm một bước xử lý đơn: lý do hủy, mã vận đơn khi giao, mã giao dịch hoàn tiền. Bắt buộc hay không tùy route.
export class OrderNoteDto {
  /**
   * Nội dung ghi chú, tối đa 500 ký tự
   * @example "Khách đổi ý"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, NOTE_MAX_LENGTH)
  note?: string;
}
