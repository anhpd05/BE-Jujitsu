import type {
  IMatchFinishedEvent,
  ScoringCorner,
  ScoringResultType,
} from '@org/messaging/scoring-competition.contract';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MATCH_DESCRIPTION_MAX_LENGTH,
  MAX_FINISH_ROUND,
  OPEN_ID_MAX_LENGTH,
  PG_INT_MAX,
} from '../../../common/constants';
import { CORNERS, MATCH_RESULT_TYPES } from '../entities/match.entity';

// Tin "trận đã xong" sân gửi qua RabbitMQ (E1). Kiểm giống RecordMatchResultDto của BTC nhưng tên trường camelCase và
// mọi trường phải có mặt: trường kết quả để trống thì gửi null, thiếu hẳn trường là tin sai khuôn. Sai khuôn thì tin
// vào DLQ, không vào tới service.
export class MatchFinishedDto implements IMatchFinishedEvent {
  /** Id trận; giới hạn trên là số nguyên lớn nhất Postgres lưu được, vượt quá thì câu SQL báo lỗi. */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  matchId!: number;

  /** Mã lần bắt đầu trận của lần chấm này (laptop sân tạo), dài 1–64 ký tự (bằng độ dài cột open_id). */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;

  /** Góc thắng: RED (đỏ) hoặc BLUE (xanh); không có hòa. */
  @IsIn(CORNERS)
  winCorner!: ScoringCorner;

  /** Cách thắng: KO, TKO, SUBMISSION, DECISION, WALKOVER; null là không ghi. */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsIn(MATCH_RESULT_TYPES)
  resultType!: ScoringResultType | null;

  /** Hiệp kết thúc trận (tính cả hiệp phụ), 1–20; null là không ghi. */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_FINISH_ROUND)
  finishRound!: number | null;

  /** Thời điểm kết thúc trong hiệp, dạng M:SS hoặc MM:SS (ví dụ "1:45"); null là không ghi. */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^\d{1,2}:\d{2}$/)
  finishTime!: string | null;

  /** Mô tả cách thắng, tối đa 1000 ký tự; null là để trống. */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(MATCH_DESCRIPTION_MAX_LENGTH)
  description!: string | null;
}
