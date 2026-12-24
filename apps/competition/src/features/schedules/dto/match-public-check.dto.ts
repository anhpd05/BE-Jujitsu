import type { IMatchPublicCheckRequest } from '@org/messaging/scoring-competition.contract';
import { IsInt, Max, Min } from 'class-validator';
import { PG_INT_MAX } from '../../../common/constants';

// Dữ liệu scoring gửi kèm câu hỏi "trận này có công khai không" (TCP match.public-check). Sai khuôn thì trả lỗi
// VALIDATION_FAILED, không vào tới service.
export class MatchPublicCheckDto implements IMatchPublicCheckRequest {
  /** Id trận; giới hạn trên là số nguyên lớn nhất Postgres lưu được, vượt quá thì câu SQL báo lỗi. */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  matchId!: number;
}
