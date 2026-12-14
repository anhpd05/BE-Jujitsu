import type { IDayPackage } from '@org/messaging/scoring-competition.contract';

/** Lịch venue đang giữ: một giải, gói từng ngày đã công bố (tăng dần theo `day`). Lưu ở `venue:event-package`. */
export interface IEventPackage {
  event_id: number;
  event_name: string;
  published_at: string | null;
  days: IDayPackage[];
}
