import { Transform } from 'class-transformer';
import {
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  ADDRESS_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Số điện thoại Việt Nam: 0 hoặc +84 rồi 9–10 chữ số.
const VIETNAM_PHONE_PATTERN = /^(0|\+84)\d{9,10}$/;

// Thông tin người nhận hàng fan nhập khi đặt đơn.
export class DeliveryInfoDto {
  /**
   * Họ tên người nhận
   * @example "Nguyễn Văn A"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  full_name!: string;

  /**
   * Số điện thoại người nhận
   * @example "0912345678"
   */
  @Transform(trimStringField)
  @IsString()
  @Matches(VIETNAM_PHONE_PATTERN, {
    message: 'phone không đúng dạng số điện thoại Việt Nam',
  })
  phone!: string;

  /**
   * Địa chỉ giao hàng đầy đủ
   * @example "12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, ADDRESS_MAX_LENGTH)
  address!: string;

  /** Ghi chú cho người giao */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(NOTE_MAX_LENGTH)
  note?: string;
}
