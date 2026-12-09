import { Matches } from 'class-validator';

// Body báo tiến độ: `ref` là thứ vừa làm (id video, id VĐV, "rules"...); cùng ref trong kỳ chỉ tính một lần.
export class MissionProgressDto {
  /**
   * Id thứ vừa làm, 1–64 ký tự chữ, số, - _ : .
   * @example "video_6650f1c2"
   */
  @Matches(/^[A-Za-z0-9_.:-]{1,64}$/, { message: 'ref không hợp lệ' })
  ref!: string;
}
