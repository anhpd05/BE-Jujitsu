import type { IMatchView } from '../../matches/types/matches.types';
import type { SeatRole, SeatSource } from './referee-assignments.types';

// Một ghế chấm của một trận như màn phân công hiển thị.
export interface ISeatView {
  refereeId: number | null;
  source: SeatSource;
}

// Một trận trên màn phân công: trận (để dựng tên, giờ, hai góc) kèm bốn ghế.
export interface IAssignMatchView {
  view: IMatchView;
  // Đã/đang đấu: không bốc thăm được nữa.
  isLocked: boolean;
  athleteClubIds: number[];
  seats: Record<SeatRole, ISeatView>;
}

// Một sàn trên màn phân công.
export interface IAssignSlotView {
  id: number;
  name: string;
  day: number;
  startTime: string;
  endTime: string;
  matches: IAssignMatchView[];
}

// Toàn màn phân công một ngày. `blocked` cho biết vì sao chưa phân công được.
export interface IAssignmentView {
  blocked: 'no-schedule' | 'no-referees' | null;
  publishedAt: Date | null;
  days: { day: number; date: string }[];
  slots: IAssignSlotView[];
  totals: { seats: number; filled: number };
}

// Kết quả bốc thăm ba giám định cho một trận; `saved` = đã ghi vào trận.
export interface IDrawView {
  matchId: number;
  refereeId: number;
  judges: Record<'J1' | 'J2' | 'J3', number>;
  chances: { refereeId: number; chance: number }[];
  saved: boolean;
}
