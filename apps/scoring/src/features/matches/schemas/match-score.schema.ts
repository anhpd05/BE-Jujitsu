import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type {
  ScoringCorner,
  ScoringResultType,
} from '@org/messaging/scoring-competition.contract';
import {
  MAX_WARNINGS,
  NAME_MAX_LENGTH,
  OPEN_ID_MAX_LENGTH,
  ROUND_LABEL_MAX_LENGTH,
} from '../../../common/constants';
import type { IJudgeSheet } from '../types/matches.types';

// Collection match_scores (Mongo scoring_db): mỗi trận một document, giữ phiếu thô đã duyệt của từng hiệp và kết quả
// trận do laptop sân gửi lên. Writer lưu đúng như sân gửi, không tự tính lại điểm.
// - _id = matchId của competition (Postgres), nên một trận chỉ có một document, không cần khóa ngoại thật.
// - rounds là object theo số hiệp ({ "1": [phiếu J1..], "2": [...] }) chứ không phải mảng: lưu một hiệp là một $set
//   vào 'rounds.<số hiệp>', gửi lại cùng hiệp thì ghi đè chứ không nhân đôi.
// - openId = mã lần mở trận hiện hành; lệnh mang mã khác bị coi là cũ (409). null = đã hủy mở.

const CORNERS = ['RED', 'BLUE'] as const satisfies readonly ScoringCorner[];
const RESULT_TYPES = [
  'KO',
  'TKO',
  'SUBMISSION',
  'DECISION',
  'WALKOVER',
] as const satisfies readonly ScoringResultType[];

// Điểm thô của một góc trên phiếu một giám định: số nguyên không âm (trường cảnh cáo có trần).
@Schema({ _id: false })
export class CornerSheet {
  @Prop({ type: Number, required: true, min: 0 })
  out_of_bound!: number;

  @Prop({ type: Number, required: true, min: 0 })
  minus_point!: number;

  @Prop({ type: Number, required: true, min: 0 })
  plus_2point!: number;

  @Prop({ type: Number, required: true, min: 0 })
  takedown!: number;

  @Prop({ type: Number, required: true, min: 0 })
  striking!: number;

  @Prop({ type: Number, required: true, min: 0 })
  finishes!: number;

  @Prop({ type: Number, required: true, min: 0, max: MAX_WARNINGS })
  warning!: number;

  @Prop({ type: Number, required: true, min: 0 })
  technical!: number;

  @Prop({ type: Number, required: true, min: 0 })
  winning!: number;
}
export const CornerSheetSchema = SchemaFactory.createForClass(CornerSheet);

// Phiếu một giám định trong một hiệp. skipped = ghế không nộp lúc TTT duyệt hiệp.
@Schema({ _id: false })
export class JudgeSheet {
  @Prop({ type: String, required: true, maxlength: NAME_MAX_LENGTH })
  seat!: string;

  @Prop({ type: String, default: '', maxlength: NAME_MAX_LENGTH })
  name!: string;

  @Prop({ type: Boolean, default: false })
  skipped!: boolean;

  @Prop({ type: CornerSheetSchema, required: true })
  red!: CornerSheet;

  @Prop({ type: CornerSheetSchema, required: true })
  blue!: CornerSheet;
}
export const JudgeSheetSchema = SchemaFactory.createForClass(JudgeSheet);

// Một góc (VĐV và CLB) trong thông tin trận.
@Schema({ _id: false })
export class SnapshotSide {
  @Prop({ type: String, required: true, maxlength: NAME_MAX_LENGTH })
  name!: string;

  @Prop({ type: String, required: true, maxlength: NAME_MAX_LENGTH })
  club!: string;
}
export const SnapshotSideSchema = SchemaFactory.createForClass(SnapshotSide);

// Thông tin trận lấy từ gói ngày của sân, để API tra phiếu tìm trận theo số trận (bout) và hiện tên VĐV.
@Schema({ _id: false })
export class MatchSnapshot {
  @Prop({ type: Number, required: true })
  eventId!: number;

  @Prop({ type: Number, default: null })
  bout!: number | null;

  @Prop({ type: String, required: true, maxlength: NAME_MAX_LENGTH })
  category!: string;

  @Prop({ type: String, required: true, maxlength: ROUND_LABEL_MAX_LENGTH })
  round!: string;

  @Prop({ type: SnapshotSideSchema, required: true })
  red!: SnapshotSide;

  @Prop({ type: SnapshotSideSchema, required: true })
  blue!: SnapshotSide;
}
export const MatchSnapshotSchema = SchemaFactory.createForClass(MatchSnapshot);

// Kết quả trận sân gửi khi chốt, cùng các trường với tin E1.
@Schema({ _id: false })
export class MatchResult {
  @Prop({ type: String, enum: CORNERS, required: true })
  winCorner!: ScoringCorner;

  @Prop({ type: String, enum: RESULT_TYPES, default: null })
  resultType!: ScoringResultType | null;

  @Prop({ type: Number, default: null })
  finishRound!: number | null;

  @Prop({ type: String, default: null })
  finishTime!: string | null;

  @Prop({ type: String, default: null })
  description!: string | null;
}
export const MatchResultSchema = SchemaFactory.createForClass(MatchResult);

@Schema({ collection: 'match_scores', timestamps: true })
export class MatchScore {
  // matchId của competition.
  @Prop({ type: Number })
  _id!: number;

  // Mã lần mở trận hiện hành; null sau khi hủy mở.
  @Prop({ type: String, default: null, maxlength: OPEN_ID_MAX_LENGTH })
  openId!: string | null;

  @Prop({ type: Number, default: null })
  eventId!: number | null;

  @Prop({ type: Number, default: null })
  bout!: number | null;

  @Prop({ type: MatchSnapshotSchema, default: null })
  match!: MatchSnapshot | null;

  // Phiếu theo số hiệp. default {} (không phải null): $set vào 'rounds.<n>' lên trường null sẽ lỗi.
  @Prop({ type: Map, of: [JudgeSheetSchema], default: () => ({}) })
  rounds!: Map<string, JudgeSheet[]>;

  // null = trận chưa chốt.
  @Prop({ type: MatchResultSchema, default: null })
  result!: MatchResult | null;
}

export const MatchScoreSchema = SchemaFactory.createForClass(MatchScore);

// Tra phiếu theo (giải, số trận). Không unique: competition đánh số lại bout khi công bố lại lịch, nên snapshot cũ
// của một hồ sơ đã hủy có thể trùng số với trận khác.
MatchScoreSchema.index({ eventId: 1, bout: 1 });

// Kiểu đọc bằng lean(): Map của Mongoose thành object thường theo số hiệp.
export type MatchScoreRecord = Omit<MatchScore, 'rounds'> & {
  rounds: Record<string, IJudgeSheet[]>;
  createdAt: Date;
  updatedAt: Date;
};
