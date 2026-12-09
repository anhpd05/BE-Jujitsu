import { IsInt, Max, Min } from 'class-validator';
import { CART_MAX_QUANTITY_PER_ITEM } from '../../../common/constants';

// Số lượng mới của một món trong giỏ (đặt lại, không cộng dồn); 0 là bỏ món khỏi giỏ.
export class SetCartItemDto {
  /**
   * Số lượng, 0–99; 0 là bỏ khỏi giỏ
   * @example 2
   */
  @IsInt()
  @Min(0)
  @Max(CART_MAX_QUANTITY_PER_ITEM)
  quantity!: number;
}
