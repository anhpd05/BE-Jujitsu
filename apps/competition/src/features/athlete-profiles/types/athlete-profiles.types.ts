import type { Athlete } from '../../athletes/entities/athlete.entity';
import type { Match } from '../../matches/entities/match.entity';
import type { Registration } from '../../registrations/entities/registration.entity';

// Huy chương của một hồ sơ trong một hạng mục.
export type Medal = 'GOLD' | 'SILVER' | 'BRONZE';

// Bộ lọc danh sách VĐV công khai; page, limit đã có mặc định.
export interface IPublicAthleteFilter {
  page: number;
  limit: number;
  search?: string;
  discipline?: string;
}

// Phần trận đủ để tính huy chương và thành tích.
export type IMedalMatch = Pick<
  Match,
  | 'id'
  | 'roundNumber'
  | 'status'
  | 'winCorner'
  | 'resultType'
  | 'redRegistrationId'
  | 'blueRegistrationId'
>;

// Một lần thi của VĐV: hồ sơ đăng ký (kèm giải, hạng mục, loại hình), id hồ sơ ra sàn (trưởng đội nếu là thành viên
// đội), huy chương và các trận của hồ sơ đó.
export interface ICareerEntry {
  registration: Registration;
  fightingId: number;
  medal: Medal | null;
  totalRounds: number;
  matches: Match[];
}

// Hồ sơ công khai của một VĐV: hồ sơ gốc (kèm CLB) và các lần thi, mới nhất trước.
export interface IAthleteProfile {
  athlete: Athlete;
  career: ICareerEntry[];
}
