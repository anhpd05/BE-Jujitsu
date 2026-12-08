import type { Corner } from '../../matches/entities/match.entity';

/** Một người được bốc thăm: hồ sơ (cá nhân hoặc trưởng đội) và CLB của VĐV. */
export interface IDrawEntry {
  registrationId: number;
  clubId: number;
}

/** Một trận dựng từ kết quả bốc thăm, chưa lưu. Vị trí trong vòng là `branchPosition` (từ 0). */
export interface IPlannedMatch {
  roundNumber: number;
  branchPosition: number;
  redRegistrationId: number | null;
  blueRegistrationId: number | null;
  status: 'SCHEDULED' | 'BYE';
  winCorner: 'RED' | null;
  nextBranchPosition: number | null;
  nextCorner: Corner | null;
}

/** Mọi trận của một sơ đồ, vòng 1 ở index 0. */
export interface IBracketPlan {
  rounds: IPlannedMatch[][];
}
