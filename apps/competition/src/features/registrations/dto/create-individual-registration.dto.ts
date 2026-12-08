import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// BTC đăng ký một VĐV vào một hạng mục cá nhân của giải (giải lấy từ đường dẫn); hồ sơ tạo ra ở trạng thái PENDING.
export class CreateIndividualRegistrationDto {
  /**
   * Id hạng mục cá nhân của giải
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  category_id!: number;

  /**
   * Id VĐV (đang hoạt động)
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  athlete_id!: number;
}
