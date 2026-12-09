import type { CategoryGender } from '../../categories/entities/category.entity';
import type { EventStatus } from '../../events/entities/event.entity';
import type {
  Corner,
  MatchResultType,
  MatchStatus,
} from '../../matches/entities/match.entity';
import type { Slot } from '../entities/slot.entity';

/** Sàn khi đánh số trận: ngày, thứ tự hiển thị, đã bắt đầu (có trận đã công bố đang đấu hoặc đã đấu) hay chưa. */
export interface IBoutNumberingSlot {
  id: number;
  dayNumber: number;
  displayOrder: number;
  started: boolean;
}

/** Trận khi đánh số: sàn, vị trí đã công bố (sau khi chép nháp), số trận cũ. */
export interface IBoutNumberingMatch {
  id: number;
  slotId: number | null;
  queuePosition: number | null;
  boutNumber: number | null;
}

/** Số trận mới theo id trận (`null` = không có số), số trận có số, số trận đổi số so với trước. */
export interface IBoutNumberingResult {
  boutNumbers: Map<number, number | null>;
  written: number;
  renumbered: number;
}

/** Sàn đang lưu trong DB (giờ dạng `HH:MM`) kèm hàng chờ đã công bố và cờ đã bắt đầu. */
export interface IStoredSlot {
  id: number;
  name: string;
  dayNumber: number;
  date: string;
  startTime: string;
  matchMinutes: number;
  restMinutes: number;
  delayMinutes: number;
  maxMatches: number | null;
  displayOrder: number;
  publishedQueue: number[];
  started: boolean;
}

/** Bảng xếp sàn BTC gửi lên (body của PUT, `board` của publish). */
export interface IScheduleBoard {
  days: { day: number; date: string }[];
  slots: {
    id?: number | null;
    name: string;
    day: number;
    start_time: string;
    match_minutes: number;
    rest_minutes: number;
    delay_minutes: number;
    max_matches?: number | null;
    display_order: number;
    queue: number[];
  }[];
}

/** Sàn khi tính cảnh báo: giờ dự kiến của trận tính từ các tham số này và vị trí trong hàng chờ nháp. */
export interface IWarningSlot {
  id: number;
  name: string;
  dayNumber: number;
  startTime: string;
  matchMinutes: number;
  restMinutes: number;
  delayMinutes: number;
  maxMatches: number | null;
  queue: number[];
}

/** Trận (không BYE) của hạng mục đã công bố sơ đồ khi tính cảnh báo. */
export interface IWarningMatch {
  id: number;
  label: string;
  categoryId: number;
  categoryName: string;
  /** Trận nguồn không BYE (KO); vòng tròn không có. */
  feederMatchIds: number[];
  /** VĐV của góc đỏ, xanh đã biết (hồ sơ cá nhân hoặc trưởng đội). */
  athleteIds: number[];
  status: MatchStatus;
}

export interface IScheduleWarningInput {
  slots: IWarningSlot[];
  matches: IWarningMatch[];
}

/** Trận khi chọn trận cần công bố: vị trí đã công bố, vị trí nháp, nhãn để ghi cảnh báo. */
export interface IPublishCandidate {
  id: number;
  slotId: number | null;
  queuePosition: number | null;
  draftSlotId: number | null;
  draftQueuePosition: number | null;
  label: string;
}

/** Vị trí đã công bố mới của một trận (`null` = gỡ khỏi lịch). */
export interface IQueuePlace {
  slotId: number | null;
  queuePosition: number | null;
}

/** Lịch của giải: các ngày, các sàn kèm hàng chờ nháp, lúc công bố gần nhất. */
export interface IScheduleView {
  days: { day: number; date: string }[];
  slots: { slot: Slot; queue: number[] }[];
  publishedAt: Date | null;
}

/** Kết quả công bố lịch. */
export interface IPublishResult {
  ok: true;
  written: number;
  renumbered: number;
  warnings: string[];
}

/** Sàn khi dựng gói ngày cho scoring; giờ bắt đầu dạng `HH:MM:SS` như cột `time` (hoặc `HH:MM`). */
export interface IDayPackageSlotInput {
  id: number;
  name: string;
  dayNumber: number;
  date: string;
  startTime: string;
  displayOrder: number;
}

/** Sàn khi dựng lịch công khai; giờ bắt đầu dạng `HH:MM:SS` như cột `time` (hoặc `HH:MM`). */
export interface IPublicScheduleSlotInput {
  id: number;
  name: string;
  dayNumber: number;
  date: string;
  startTime: string;
  matchMinutes: number;
  restMinutes: number;
  delayMinutes: number;
  displayOrder: number;
}

/** Một góc của trận trong lịch công khai: tên, năm sinh (`'—'` khi chưa có), mã ngắn của đơn vị. */
export interface IPublicScheduleSide {
  name: string;
  year: string;
  club_short: string;
}

/** Một trận trong lịch công khai (snake_case); góc chưa có người thì `red`/`blue` là `null` và có số trận nguồn. */
export interface IPublicScheduleMatch {
  id: number;
  bout: number | null;
  round_label: string;
  category_name: string;
  discipline: string;
  gender: CategoryGender | null;
  weight_class: string | null;
  age_group: string;
  status: MatchStatus;
  time: string;
  win_corner: Corner | null;
  result_type: MatchResultType | null;
  red: IPublicScheduleSide | null;
  blue: IPublicScheduleSide | null;
  red_feeder_bout: number | null;
  blue_feeder_bout: number | null;
}

/** Một sàn trong lịch công khai: giờ bắt đầu, giờ kết thúc dự kiến (`HH:MM`) và các trận theo hàng chờ. */
export interface IPublicScheduleSlot {
  id: number;
  name: string;
  start_time: string;
  end_time: string;
  match_minutes: number;
  matches: IPublicScheduleMatch[];
}

export interface IPublicScheduleDay {
  day: number;
  date: string;
  slots: IPublicScheduleSlot[];
}

/** Lịch đã công bố của giải cho trang công khai; `days` rỗng và `not_published` khi giải chưa công bố lần nào. */
export interface IPublicSchedule {
  event: {
    id: number;
    name: string;
    start_time: string;
    status: EventStatus;
    schedule_published_at: string | null;
  };
  not_published: boolean;
  live_match_ids: number[];
  days: IPublicScheduleDay[];
}
