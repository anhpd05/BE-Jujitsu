import type { IDayPackageMatch } from '@org/messaging/scoring-competition.contract';
import type { IPublicScheduleMatch } from '../../schedules/types/schedules.types';
import type {
  Corner,
  Match,
  MatchResultType,
  MatchStatus,
} from '../entities/match.entity';

/** Trận nguồn của một góc (KO): trạng thái, số trận, để ghi "Thắng trận #…" hoặc "Đặc cách" khi góc chưa có người. */
export interface IFeederInfo {
  status: MatchStatus;
  boutNumber: number | null;
}

/** Trận đã nạp hạng mục, hồ sơ hai góc (VĐV + CLB), sàn đã công bố; kèm số vòng của sơ đồ và trận nguồn hai góc. */
export interface IMatchView {
  match: Match;
  totalRounds: number;
  isKnockout: boolean;
  feeders: { red: IFeederInfo | null; blue: IFeederInfo | null };
}

/** Điều BTC cần biết sau khi ghi kết quả (nhánh đấu đã cập nhật, báo trọng tài tải lại…). */
export interface INotice {
  text: string;
  tone: 'info' | 'warn' | 'err';
}

/** Trận đang ghi kết quả: hai góc, góc người thắng vào ở trận kế. */
export interface IResultTarget {
  redRegistrationId: number | null;
  blueRegistrationId: number | null;
  nextCorner: Corner | null;
}

/** Trận kế của trận đang ghi kết quả: trạng thái, hai góc, nhãn vòng, số trận. */
export interface INextMatchState {
  status: MatchStatus;
  redRegistrationId: number | null;
  blueRegistrationId: number | null;
  roundLabel: string;
  boutNumber: number | null;
}

/** Kết quả chính thức BTC ghi cho một trận; luôn có góc thắng (không hòa). */
export interface IRecordResultInput {
  winCorner: Corner;
  resultType: MatchResultType | null;
  finishRound: number | null;
  finishTime: string | null;
  description: string | null;
}

/**
 * Những gì cần biết về một trận khi nhận lệnh bắt đầu / hủy bắt đầu từ sân (S1): trạng thái, mã lần bắt đầu đang lưu,
 * hai góc, sàn trong lịch đã công bố (`slotId` null nghĩa là trận chưa có trong lịch đã công bố).
 */
export interface IOpeningTarget {
  status: MatchStatus;
  openId: string | null;
  redRegistrationId: number | null;
  blueRegistrationId: number | null;
  slotId: number | null;
}

/**
 * Trận khi nhận kết quả từ sân (E1): trạng thái và kết quả đang lưu, để biết tin gửi tới có trùng kết quả đã ghi không.
 */
export interface IScoringResultTarget {
  status: MatchStatus;
  winCorner: Corner | null;
  resultType: MatchResultType | null;
  finishRound: number | null;
  finishTime: string | null;
  winMethodDesc: string | null;
}

/**
 * Một trận của lịch đã công bố khi dựng gói ngày: sàn và vị trí hàng chờ (để gom, xếp; không gửi đi) và dữ liệu trận
 * gửi cho scoring.
 */
export interface IDayPackageRow {
  slotId: number | null;
  queuePosition: number | null;
  match: IDayPackageMatch;
}

/**
 * Một trận của lịch đã công bố khi dựng lịch công khai: sàn và vị trí hàng chờ (để gom, xếp, tính giờ) và dữ liệu trận
 * (chưa có giờ; giờ tính từ sàn lúc dựng lịch).
 */
export interface IPublicScheduleRow {
  slotId: number | null;
  queuePosition: number | null;
  match: Omit<IPublicScheduleMatch, 'time'>;
}
