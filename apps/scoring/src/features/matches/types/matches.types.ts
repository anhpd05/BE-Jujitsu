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
