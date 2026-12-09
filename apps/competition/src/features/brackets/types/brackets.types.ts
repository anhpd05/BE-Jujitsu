import type { Category } from '../../categories/entities/category.entity';
import type { Corner } from '../../matches/entities/match.entity';
import type { IMatchView } from '../../matches/types/matches.types';
import type { Registration } from '../../registrations/entities/registration.entity';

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

/** Trước khi bốc: người đủ điều kiện (hồ sơ đã nạp VĐV + CLB), số CLB, các luật bốc thăm bị vi phạm (chỉ cảnh báo). */
export interface IBracketSetup {
  participants: Registration[];
  clubCount: number;
  violations: string[];
}

/** Một vòng của sơ đồ: nhãn và các trận theo vị trí. */
export interface IBracketRound {
  label: string;
  matches: IMatchView[];
}

/** Sơ đồ của một hạng mục: các vòng, người tham gia, nhà vô địch (KO), chung kết đang đấu, cặp vòng 1 cùng CLB. */
export interface IBracketView {
  category: Category;
  isKnockout: boolean;
  rounds: IBracketRound[];
  participants: Registration[];
  champion: Registration | null;
  finalFighting: boolean;
  sameClubPairs: string[];
}
