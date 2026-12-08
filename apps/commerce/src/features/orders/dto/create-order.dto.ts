import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CART_MAX_ITEMS, PG_INT_MAX } from '../../../common/constants';
import { DeliveryInfoDto } from './delivery-info.dto';

// Dữ liệu fan gửi khi đặt đơn từ giỏ hàng. Kèm header Idempotency-Key để bấm hai lần không tạo hai đơn.
export class CreateOrderDto {
  /** Chỉ đặt các biến thể này trong giỏ; không gửi thì đặt cả giỏ (bỏ qua món hết hàng thì 409) */
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CART_MAX_ITEMS)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(PG_INT_MAX, { each: true })
  variant_ids?: number[];

  /** Người nhận hàng */
  @ValidateNested()
  @Type(() => DeliveryInfoDto)
  delivery_info!: DeliveryInfoDto;
}
