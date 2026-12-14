// Khuôn dữ liệu venue trả FE, đúng tên trường FE đọc thẳng từ response (BaseWeb-Jujitsu: Side và MatchDTO ở
// src/api/competition/matches.ts, MatCard ở src/api/scoring/venue.ts). Đổi bên này thì sửa FE cùng lúc.
import type {
  ScoringCorner,
  ScoringMatchStatus,
} from '@org/messaging/scoring-competition.contract';

// Một góc đấu: unit/unitShort là tên CLB; state 'tbd' là góc chưa có người (chờ người thắng trận trước).
export interface IVenueSide {
  name: string;
  unit: string;
  unitShort: string;
  unitId: number | null;
  year: string;
  known: boolean;
  state: '' | 'win' | 'lose' | 'tbd';
}

// Trận hiện trên thẻ sàn: trận đang đấu, không có thì trận chờ đấu đầu hàng.
export interface IMatCardNext {
  id: string;
  bout: number | null;
  category: string;
  round: string;
  red: IVenueSide;
  blue: IVenueSide;
  walkover: boolean;
}

// Dải thời gian của sàn: start là phút tính từ 0 giờ, pace là phút mỗi trận, started là số trận đã rời trạng thái chờ.
export interface IMatTimeline {
  name: string;
  start: number;
  count: number;
  pace: number;
  started: number;
}

// Một thẻ sàn ở màn chọn sàn. timeRange dạng "14:30 – 16:15".
export interface IMatCard {
  slotId: string;
  name: string;
  timeRange: string;
  total: number;
  done: number;
  waiting: number;
  live: boolean;
  next: IMatCardNext | null;
  timeline: IMatTimeline;
}

// Một trận như mọi màn FE hiển thị (MatchDTO của FE).
export interface IVenueMatch {
  id: string;
  eventId: string;
  categoryId: string;
  categoryName: string;
  categoryGender: 'M' | 'F' | null;
  categoryAgeGroup: string;
  categoryOrder: number;
  categoryPublished: boolean;
  categoryBracket: 'none' | 'draft' | 'published';
  bracketRounds: number;
  roundNumber: number;
  roundLabel: string;
  status: ScoringMatchStatus;
  bye: boolean;
  roundRobin: boolean;
  bout: number | null;
  day: number | null;
  date: string | null;
  slotId: string | null;
  slotName: string | null;
  time: string | null;
  queuePosition: number | null;
  red: IVenueSide;
  blue: IVenueSide;
  redEntryId: number | null;
  blueEntryId: number | null;
  redAthleteId: number | null;
  blueAthleteId: number | null;
  scoreRed: number;
  scoreBlue: number;
  winCorner: ScoringCorner | null;
  resultType: string | null;
  resultText: string;
  winText: string;
  winMethod: string | null;
  finishRound: number | null;
  finishTime: string | null;
  referee: string | null;
}

/** Một ngày thi đấu trong lịch venue đang giữ (tab ngày ở màn chọn sàn). */
export interface IVenueDay {
  day: number;
  date: string;
}

/** GET /context: giải venue đang giữ và các ngày của giải; chưa chọn giải thì JSON null. */
export interface IVenueContext {
  eventId: string;
  eventName: string;
  publishedAt: string | null;
  days: IVenueDay[];
}
