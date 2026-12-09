import type { AthleteGender } from '../../athletes/entities/athlete.entity';
import type { Corner } from '../../matches/entities/match.entity';
import type { WeighStatus } from '../entities/weigh-in.entity';

/** Trạng thái một góc khi quyết định chốt cân: TBD = góc chưa có người, null = có người nhưng chưa có phán quyết. */
export type CornerWeighState = WeighStatus | 'TBD' | null;

/**
 * Điều chốt cân sẽ làm với một trận: OK hai góc đạt (đánh thường), WALKOVER một góc rớt (góc kia thắng WO), HELD còn góc
 * chưa có người hoặc chưa cân (giữ chờ), NO_WINNER hai góc rớt (giữ chờ BTC xử lý, không tự ghi kết quả).
 */
export type WeighOutcomeKind = 'OK' | 'WALKOVER' | 'HELD' | 'NO_WINNER';

export interface IWeighOutcome {
  kind: WeighOutcomeKind;
  /** Góc thắng WO; chỉ có khi kind = WALKOVER */
  winCorner: Corner | null;
}

/** Một dòng cân như BTC thấy; kg là chuỗi để ô nhập số giữ nguyên chữ BTC gõ (rỗng = chưa nhập). */
export interface IWeighEntryView {
  time: string;
  kg: string;
  status: WeighStatus | null;
  committed: boolean;
}

/** Một góc của một trận trong ngày: người cần cân, hoặc chỗ giữ khi góc chưa có người. */
export type IWeighCorner = {
  match_id: number;
  bout: number | null;
  round_label: string;
  corner: 'red' | 'blue';
  category_id: number;
  category_name: string;
  age_group: string;
  limit_kg: number | null;
  match_finished: boolean;
} & (
  | { tbd: true; placeholder: string }
  | {
      tbd: false;
      entry_id: number;
      name: string;
      unit: string;
      unit_short: string;
      gender: AthleteGender;
      entry: IWeighEntryView;
    }
);

/** Số liệu một ngày; mỗi hồ sơ tính một lần dù đánh nhiều trận trong ngày. */
export interface IWeighDayStats {
  total: number;
  corners: number;
  tbd: number;
  weighed: number;
  passed: number;
  failed: number;
  entered: number;
  pending: number;
}

export interface IWeighDaySummary {
  day: number;
  date: string;
  committed: boolean;
  saved_at: string;
  mats: number;
  matches: number;
  stats: IWeighDayStats;
}
