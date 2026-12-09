// Kiểu dùng chung của phân công trọng tài: ghế, luật ê-kíp, ứng viên và kết quả bốc thăm.

// Ghế chấm trong một trận: ba giám định và trọng tài đài.
export const SEAT_ROLES = ['J1', 'J2', 'J3', 'REF'] as const;
export type SeatRole = (typeof SEAT_ROLES)[number];

// Ai điền ghế: bốc thăm (AUTO) hay BTC làm tay (MANUAL).
export const SEAT_SOURCES = ['AUTO', 'MANUAL'] as const;
export type SeatSource = (typeof SEAT_SOURCES)[number];

// Một người ngồi một ghế trong một trận. `seat` null = giám định đã chọn nhưng chưa có ô J1/J2/J3: luật ê-kíp tự mô phỏng
// ô ít lặp nhất cho người đó (giống mma).
export interface ICrewMember {
  refereeId: number;
  seat: SeatRole | null;
}

// Một trận trong chuỗi các trận của một sàn (theo hàng chờ) khi xét luật ê-kíp. `freeJudgeSeats` là các ô giám định còn
// trống của trận, bắt buộc khi có thành viên chưa có ô.
export interface ICrewMatch {
  matchId: number;
  members: ICrewMember[];
  freeJudgeSeats?: SeatRole[];
}

// Ngưỡng luật ê-kíp; null = tắt luật đó. Full: cả 4 người giống nhau; near: cùng nhóm 2 người trở lên.
export interface ICrewRules {
  maxRunFullCrew: number | null;
  maxRunNearCrew: number | null;
}

// Ba loại vi phạm luật ê-kíp.
export type CrewViolationCode =
  | 'CREW_FULL_REPEAT'
  | 'CREW_NEAR_REPEAT'
  | 'CREW_SEAT_REPEAT';

// Một lần vi phạm: các trận liên quan (theo id), những người liên quan, độ dài chuỗi và ngưỡng nếu có.
export interface ICrewViolation {
  code: CrewViolationCode;
  matchIds: number[];
  refereeIds: number[];
  runLength: number | null;
  limit: number | null;
}

// Một ứng viên bốc thăm: đơn vị lúc chụp, cờ trung lập và số lần làm giám định trong ngày.
export interface IDrawCandidate {
  refereeId: number;
  unitId: number | null;
  isNeutral: boolean;
  judgeLoad: number;
}

// Kết quả bốc thăm ba giám định cho một trận: người ở J1, J2, J3 và tỉ lệ trúng của từng ứng viên (0 đến 1).
export interface IDrawResult {
  judges: [number, number, number];
  chances: Map<number, number>;
}
