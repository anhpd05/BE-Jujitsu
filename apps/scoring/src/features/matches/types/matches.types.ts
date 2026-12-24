import type {
  ScoringCorner,
  ScoringResultType,
} from '@org/messaging/scoring-competition.contract';

// Một góc trong thông tin trận sân gửi kèm (lấy từ gói ngày).
export interface ISnapshotSide {
  name: string;
  club: string;
}

// Thông tin trận để tra phiếu theo số trận và hiện tên VĐV. Lấy từ gói ngày của laptop sân.
export interface IMatchSnapshot {
  eventId: number;
  bout: number | null;
  category: string;
  round: string;
  red: ISnapshotSide;
  blue: ISnapshotSide;
}

// Điểm thô của một góc trên phiếu một giám định, đúng tên trường của lõi chấm TTTTC.
export interface ICornerSheet {
  out_of_bound: number;
  minus_point: number;
  plus_2point: number;
  takedown: number;
  striking: number;
  finishes: number;
  warning: number;
  technical: number;
  winning: number;
}

// Phiếu một giám định trong một hiệp đã duyệt. skipped = ghế không nộp lúc TTT duyệt.
export interface IJudgeSheet {
  seat: string;
  name: string;
  skipped: boolean;
  red: ICornerSheet;
  blue: ICornerSheet;
}

// Kết quả trận sân gửi khi chốt, cùng các trường với tin E1 (IMatchFinishedEvent) trừ matchId và openId.
export interface IMatchResult {
  winCorner: ScoringCorner;
  resultType: ScoringResultType | null;
  finishRound: number | null;
  finishTime: string | null;
  description: string | null;
}

// Kết quả tra phiếu trả cho FE màn "Truy xuất điểm". Mỗi góc rút gọn: tech = technical, win = winning,
// pen = minus_point, fin = finishes.
export interface IScoreLine {
  tech: number;
  win: number;
  pen: number;
  fin: number;
}
export interface IJudgeScore {
  judge: string;
  approved: boolean;
  red: IScoreLine;
  blue: IScoreLine;
}
export interface IScoreRound {
  round: number;
  judges: IJudgeScore[];
}
export interface IScoreMatch {
  category: string;
  round: string;
  red: string;
  blue: string;
}
// notfound: chưa có hồ sơ (hoặc số trận sai dạng). nopoints: có hồ sơ nhưng chưa phiếu nào được nộp.
// ok: có phiếu; source 'live' khi trận chưa có kết quả, 'archive' khi đã có.
export type IScoreLookup =
  | { state: 'notfound' }
  | { state: 'nopoints'; match: IScoreMatch }
  | {
      state: 'ok';
      source: 'live' | 'archive';
      match: IScoreMatch;
      rounds: IScoreRound[];
    };

// Điểm một trận cho khán giả: GET public/matches/:id/score, ack của `watch` và sự kiện `score` cùng một khuôn này.
// Luôn là trọn bảng điểm, không phải phần thay đổi. match null khi waiting: app lấy tên hai góc từ lịch thi đấu.
export interface IPublicScore {
  matchId: number;
  status: 'waiting' | 'live' | 'finished';
  match: Omit<IMatchSnapshot, 'eventId'> | null;
  rounds: IScoreRound[];
  result: Omit<IMatchResult, 'description'> | null;
  /** Lần đổi gần nhất (ISO), null khi chưa có hồ sơ. App bỏ bản có mốc cũ hơn bản đang hiện. */
  updatedAt: string | null;
}

// Trả lời lệnh `watch` của khán giả. MATCH_NOT_FOUND: trận không có hoặc không công khai, thử lại vô ích.
// SCORE_UNAVAILABLE: tạm chưa hỏi được, app thử lại. WATCH_REPLACED: chính máy đó đã chuyển sang trận khác.
export type WatchAck =
  | { ok: true; score: IPublicScore }
  | {
      ok: false;
      code:
        | 'COMMAND_INVALID'
        | 'MATCH_NOT_FOUND'
        | 'SCORE_UNAVAILABLE'
        | 'WATCH_REPLACED';
    };

// Một trận trong file lịch sử điểm của một ngày: thông tin từ gói ngày, kết quả và phiếu (rỗng khi chưa đấu).
export interface IDayScoreMatch {
  slot: string;
  bout: number | null;
  category: string;
  round: string;
  red: string;
  blue: string;
  result: IMatchResult | null;
  rounds: IScoreRound[];
}

// Lịch sử điểm một ngày thi đấu đã công bố, trận theo thứ tự sàn và hàng chờ.
export interface IDayScores {
  eventName: string;
  day: number;
  date: string;
  matches: IDayScoreMatch[];
}
