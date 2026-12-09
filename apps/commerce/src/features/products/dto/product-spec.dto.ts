import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { trimStringField } from '../../../common/validators';

// Một dòng thông số kỹ thuật của sản phẩm.
export class ProductSpecDto {
  /**
   * Tên thông số
   * @example "Chất liệu"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, 100)
  label!: string;

  /**
   * Giá trị
   * @example "Cotton 100%"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, 500)
  value!: string;
}
