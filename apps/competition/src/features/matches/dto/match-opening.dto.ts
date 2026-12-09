import type { IMatchOpeningRequest } from '@org/messaging/scoring-competition.contract';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { OPEN_ID_MAX_LENGTH, PG_INT_MAX } from '../../../common/constants';

// Dữ liệu sân gửi kèm lệnh bắt đầu / hủy bắt đầu trận (S1, qua TCP). Sai khuôn thì trả lỗi VALIDATION_FAILED kèm tên
// trường sai, không vào tới service.
export class MatchOpeningDto implements IMatchOpeningRequest {
  /** Id trận; giới hạn trên là số nguyên lớn nhất Postgres lưu được, vượt quá thì câu SQL báo lỗi. */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  matchId!: number;

  /** Mã lần bắt đầu trận do laptop ở sân tạo, dài 1–64 ký tự (bằng độ dài cột open_id). */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;
}
