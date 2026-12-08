import { ArrayMaxSize, ArrayMinSize, IsArray } from 'class-validator';
import { BRACKET_MAX_ENTRIES } from '../../../common/constants';

// BTC xếp tay sơ đồ loại trực tiếp nháp. Từng ô do service kiểm (id hồ sơ đã duyệt hoặc null), sai thì 400 INVALID_SLOTS.
export class SaveKnockoutSlotsDto {
  /**
   * Ô vòng 1 theo thứ tự (cặp i là ô 2i, 2i+1): id hồ sơ đã duyệt hoặc null (BYE); đúng cỡ nhánh, mỗi người một ô
   * @example [12, 15, 18, null]
   */
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(BRACKET_MAX_ENTRIES)
  slots!: (number | null)[];
}
