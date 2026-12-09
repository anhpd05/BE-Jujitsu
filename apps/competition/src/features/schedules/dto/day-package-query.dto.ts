import type { IDayPackageRequest } from '@org/messaging/scoring-competition.contract';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Dữ liệu sân gửi kèm lệnh lấy gói một ngày (TCP day-package.get). Sai khuôn thì trả lỗi VALIDATION_FAILED kèm tên
// trường sai, không vào tới service.
export class DayPackageQueryDto implements IDayPackageRequest {
  /** Id giải; giới hạn trên là số nguyên lớn nhất Postgres lưu được, vượt quá thì câu SQL báo lỗi. */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  eventId!: number;

  /**
   * Số thứ tự ngày thi đấu (1, 2…). Cận trên 366 chỉ chặn số vô lý; ngày không có sàn (ví dụ 99) vẫn qua đây để service
   * trả DAY_NOT_FOUND, đúng lỗi scoring chờ.
   */
  @IsInt()
  @Min(1)
  @Max(366)
  day!: number;
}
