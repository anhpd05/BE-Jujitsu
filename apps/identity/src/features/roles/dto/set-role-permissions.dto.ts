import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Danh sách quyền của role sau khi lưu; thay toàn bộ quyền cũ.
export class SetRolePermissionsDto {
  /**
   * Id mọi quyền của role sau khi lưu (thay toàn bộ); thiếu quyền phụ thuộc thì 400
   * @example [1, 2]
   */
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(PG_INT_MAX, { each: true })
  permission_ids!: number[];
}
