import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  MISSION_MAX_REWARD,
  MISSION_MAX_TARGET,
} from '../../../common/constants';
import {
  MISSION_ACTIONS,
  MISSION_PERIODS,
  MISSION_TRACKINGS,
  type MissionAction,
  type MissionPeriod,
  type MissionTracking,
} from '../types/missions.types';

// Body thêm/sửa nhiệm vụ: form CMS luôn gửi đủ trường (sửa thì `code` bị bỏ qua, không đổi được).
export class SaveMissionDto {
  /**
   * Mã nhiệm vụ app dùng, chữ hoa, số, gạch dưới
   * @example "WATCH_VIDEO_3"
   */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z0-9_]{2,50}$/, { message: 'code không hợp lệ' })
  code!: string;

  /**
   * Tên hiển thị
   * @example "Xem 3 video"
   */
  @IsString()
  @Length(1, 100)
  title!: string;

  /**
   * Tên icon của app
   * @example "play-circle"
   */
  @IsString()
  @Length(1, 50)
  icon!: string;

  /**
   * Số Xu thưởng
   * @example 20
   */
  @IsInt()
  @Min(1)
  @Max(MISSION_MAX_REWARD)
  reward!: number;

  /**
   * Số lần phải làm trong kỳ
   * @example 3
   */
  @IsInt()
  @Min(1)
  @Max(MISSION_MAX_TARGET)
  target!: number;

  /** Kỳ: DAILY hoặc WEEKLY */
  @IsIn(MISSION_PERIODS)
  period!: MissionPeriod;

  /** Việc phải làm */
  @IsIn(MISSION_ACTIONS)
  action!: MissionAction;

  /** CLIENT = app báo tiến độ, SYSTEM = server tự cộng */
  @IsIn(MISSION_TRACKINGS)
  tracking!: MissionTracking;

  /**
   * Thứ tự hiển thị, nhỏ trước
   * @example 1
   */
  @IsInt()
  @Min(0)
  @Max(999)
  display_order!: number;

  /** Đang bật */
  @IsBoolean()
  is_active!: boolean;
}
