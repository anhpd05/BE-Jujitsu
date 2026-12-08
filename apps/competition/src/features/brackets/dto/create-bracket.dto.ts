import { IsBoolean, IsIn } from 'class-validator';
import {
  BRACKET_TYPES,
  type BracketType,
} from '../../categories/entities/category.entity';

// BTC bốc thăm sơ đồ nháp cho hạng mục đã khóa danh sách.
export class CreateBracketDto {
  /**
   * Kiểu sơ đồ: SINGLE_ELIMINATION (loại trực tiếp) hoặc ROUND_ROBIN (vòng tròn)
   * @example "SINGLE_ELIMINATION"
   */
  @IsIn(BRACKET_TYPES)
  type!: BracketType;

  /**
   * true: VĐV cùng CLB gặp nhau muộn nhất có thể (chỉ loại trực tiếp)
   * @example true
   */
  @IsBoolean()
  avoid_same_club!: boolean;
}
