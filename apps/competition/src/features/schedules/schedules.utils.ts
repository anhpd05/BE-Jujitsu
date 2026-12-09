import { ConflictException, NotFoundException } from '@nestjs/common';
import type { IDayPackage } from '@org/messaging/scoring-competition.contract';
import type {
  IDayPackageRow,
  IPublicScheduleRow,
} from '../matches/types/matches.types';
import {
  formatMinutesAsTime,
  getPlannedStartMinutes,
  parseTimeToMinutes,
} from '../matches/matches.utils';
import type {
  IBoutNumberingMatch,
  IBoutNumberingResult,
  IBoutNumberingSlot,
  IDayPackageSlotInput,
  IPublicSchedule,
  IPublicScheduleDay,
  IPublicScheduleSlotInput,
  IPublishCandidate,
  IQueuePlace,
  IScheduleBoard,
  IScheduleWarningInput,
  IStoredSlot,
  IWarningMatch,
  IWarningSlot,
} from './types/schedules.types';

// Hàm thuần của lịch thi đấu: đánh số trận, khóa sàn đã bắt đầu, chọn trận cần công bố, cảnh báo bảng xếp sàn, gói dữ
// liệu một ngày cho scoring.

// Số phút của một ngày: giờ kết thúc dự kiến quá mốc này là quá 24:00.
const MINUTES_PER_DAY = 24 * 60;

/**
 * Đánh số trận đã công bố: theo ngày tăng dần; trong ngày lặp vị trí 0, 1, 2… và ở mỗi vị trí lần lượt các sàn theo
 * thứ tự hiển thị rồi id (xen kẽ sàn). Trận trên sàn đã bắt đầu giữ số cũ; trận khác nhận số nhỏ nhất (từ 1) chưa thuộc
 * sàn đã bắt đầu và chưa phát. Trận không có sàn không có số.
 */
export function numberPublishedBouts(
  slots: IBoutNumberingSlot[],
  matches: IBoutNumberingMatch[],
): IBoutNumberingResult {
  const startedIds = new Set(
    slots.filter((slot) => slot.started).map((slot) => slot.id),
  );
  const keptNumbers = new Set<number>();
  const queues = new Map<number, Map<number, IBoutNumberingMatch>>();
  const boutNumbers = new Map<number, number | null>();
  for (const match of matches) {
    boutNumbers.set(match.id, null);
    if (match.slotId === null || match.queuePosition === null) continue;
    if (startedIds.has(match.slotId) && match.boutNumber !== null) {
      keptNumbers.add(match.boutNumber);
    }
    const queue = queues.get(match.slotId) ?? new Map();
    queue.set(match.queuePosition, match);
    queues.set(match.slotId, queue);
  }

  let candidate = 1;
  const takeNumber = () => {
    while (keptNumbers.has(candidate)) candidate++;
    return candidate++;
  };
  const ordered = [...slots].sort(
    (a, b) =>
      a.dayNumber - b.dayNumber ||
      a.displayOrder - b.displayOrder ||
      a.id - b.id,
  );
  for (const daySlots of groupByDay(ordered)) {
    const depth = Math.max(
      0,
      ...daySlots.map((slot) =>
        Math.max(-1, ...(queues.get(slot.id)?.keys() ?? [])),
      ),
    );
    for (let position = 0; position <= depth; position++) {
      for (const slot of daySlots) {
        const match = queues.get(slot.id)?.get(position);
        if (!match) continue;
        boutNumbers.set(
          match.id,
          slot.started ? match.boutNumber : takeNumber(),
        );
      }
    }
  }

  let written = 0;
  let renumbered = 0;
  for (const match of matches) {
    const boutNumber = boutNumbers.get(match.id) ?? null;
    if (boutNumber !== null) written++;
    if (boutNumber !== match.boutNumber) renumbered++;
  }
  return { boutNumbers, written, renumbered };
}

/**
 * Sàn đã bắt đầu chỉ được đổi tên: phải còn trong bảng, giữ ngày (cả ngày lịch của ngày đó), giờ bắt đầu, phút mỗi
 * trận, phút nghỉ, độ trễ, số trận tối đa, thứ tự hiển thị và hàng chờ đúng bằng hàng chờ đã công bố. Sai thì 409
 * SLOT_STARTED. Sàn chưa bắt đầu không kiểm.
 */
export function assertStartedSlotsUnchanged(
  stored: IStoredSlot[],
  board: IScheduleBoard,
): void {
  for (const slot of stored) {
    if (!slot.started) continue;
    const sent = board.slots.find((item) => item.id === slot.id);
    const day = board.days.find((item) => item.day === slot.dayNumber);
    const unchanged =
      sent !== undefined &&
      day !== undefined &&
      day.date === slot.date &&
      sent.day === slot.dayNumber &&
      sent.start_time === slot.startTime &&
      sent.match_minutes === slot.matchMinutes &&
      sent.rest_minutes === slot.restMinutes &&
      sent.delay_minutes === slot.delayMinutes &&
      (sent.max_matches ?? null) === slot.maxMatches &&
      sent.display_order === slot.displayOrder &&
      sameOrder(sent.queue, slot.publishedQueue);
    if (!unchanged) throw new ConflictException('SLOT_STARTED');
  }
}

/**
 * Chọn trận cần chép nháp sang đã công bố. `all`: mọi trận có nháp khác đã công bố (nháp trống là gỡ khỏi lịch).
 * `day`: trận có sàn nháp ở ngày `day` (chép nháp); trận đã công bố ở ngày `day` mà nháp trống (gỡ); trận đã công bố ở
 * ngày `day` mà nháp ở ngày khác thì giữ nguyên và cảnh báo. Sau khi áp thay đổi, hai trận cùng sàn cùng vị trí → 409
 * QUEUE_POSITION_CONFLICT.
 */
export function selectMatchesToPublish(
  matches: IPublishCandidate[],
  dayNumberBySlotId: Map<number, number>,
  scope: 'day' | 'all',
  day: number,
): { changes: Map<number, IQueuePlace>; warnings: string[] } {
  const changes = new Map<number, IQueuePlace>();
  const warnings: string[] = [];
  const dayOf = (slotId: number | null) =>
    slotId === null ? null : (dayNumberBySlotId.get(slotId) ?? null);
  for (const match of matches) {
    const draft: IQueuePlace = {
      slotId: match.draftSlotId,
      queuePosition: match.draftQueuePosition,
    };
    const draftDay = dayOf(match.draftSlotId);
    const publishedDay = dayOf(match.slotId);
    let target: IQueuePlace | null = null;
    if (scope === 'all' || draftDay === day) {
      target = draft;
    } else if (publishedDay === day && draftDay === null) {
      target = { slotId: null, queuePosition: null };
    } else if (publishedDay === day) {
      warnings.push(
        `${match.label}: đã chuyển sang ngày ${draftDay} trong bảng nháp, công bố ngày ${draftDay} để chuyển`,
      );
    }
    if (
      target &&
      (target.slotId !== match.slotId ||
        target.queuePosition !== match.queuePosition)
    ) {
      changes.set(match.id, target);
    }
  }

  const taken = new Set<string>();
  for (const match of matches) {
    const place = changes.get(match.id) ?? match;
    if (place.slotId === null) continue;
    const key = `${place.slotId}:${place.queuePosition}`;
    if (taken.has(key)) throw new ConflictException('QUEUE_POSITION_CONFLICT');
    taken.add(key);
  }
  return { changes, warnings };
}

/**
 * Cảnh báo bảng xếp sàn nháp (không chặn), theo thứ tự: phụ thuộc trận nguồn, VĐV chồng giờ ở hai sàn, sàn quá tải,
 * hạng mục còn trận chưa xếp sàn.
 */
export function buildScheduleWarnings(input: IScheduleWarningInput): string[] {
  const placements = placeMatches(input.slots);
  return [
    ...findDependencyWarnings(input.matches, placements),
    ...findOverlapWarnings(input.matches, placements),
    ...findOverloadWarnings(input.slots),
    ...findUnscheduledWarnings(input.matches, placements),
  ];
}

/**
 * Gói dữ liệu ngày `day` cho scoring từ sàn và trận đã công bố. Ngày không có sàn → 404 DAY_NOT_FOUND; có sàn nhưng chưa
 * có trận đã công bố → 409 DAY_NOT_PUBLISHED.
 */
export function buildDayPackage(input: {
  event: { id: number; name: string; schedulePublishedAt: Date | null };
  day: number;
  slots: IDayPackageSlotInput[];
  rows: IDayPackageRow[];
}): IDayPackage {
  // Bước 1: lấy sàn của ngày, xếp theo thứ tự hiển thị rồi id. Không có sàn → 404.
  const daySlots = input.slots
    .filter((slot) => slot.dayNumber === input.day)
    .sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);
  if (daySlots.length === 0) throw new NotFoundException('DAY_NOT_FOUND');
  // Bước 2: lấy trận nằm trên các sàn đó. Không có trận nào → 409.
  const slotIds = new Set(daySlots.map((slot) => slot.id));
  const dayRows = input.rows.filter(
    (row) => row.slotId !== null && slotIds.has(row.slotId),
  );
  if (dayRows.length === 0) throw new ConflictException('DAY_NOT_PUBLISHED');
  // Bước 3: mỗi sàn kèm trận theo hàng chờ; `started` là sàn đã có trận đang đấu hoặc đã đấu (giống luật khóa sàn).
  return {
    event_id: input.event.id,
    event_name: input.event.name,
    day: input.day,
    date: daySlots[0].date,
    published_at: input.event.schedulePublishedAt?.toISOString() ?? null,
    slots: daySlots.map((slot) => {
      const matches = dayRows
        .filter((row) => row.slotId === slot.id)
        .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0))
        .map((row) => row.match);
      return {
        id: slot.id,
        name: slot.name,
        start_time: slot.startTime.slice(0, 5),
        started: matches.some(
          (match) => match.status === 'FIGHTING' || match.status === 'FINISHED',
        ),
        matches,
      };
    }),
  };
}

/**
 * Lịch công bố của giải cho trang công khai: ngày → sàn → trận theo hàng chờ, kèm giờ dự kiến mỗi trận, giờ kết thúc
 * mỗi sàn và id các trận đang đấu. Giải chưa công bố lần nào thì `not_published` và không có ngày.
 */
export function buildPublicSchedule(input: {
  event: {
    id: number;
    name: string;
    startTime: Date;
    status: IPublicSchedule['event']['status'];
    schedulePublishedAt: Date | null;
  };
  slots: IPublicScheduleSlotInput[];
  rows: IPublicScheduleRow[];
}): IPublicSchedule {
  const { event } = input;
  const notPublished = event.schedulePublishedAt === null;
  const days: IPublicScheduleDay[] = [];
  const liveMatchIds: number[] = [];
  // Bước 1: giải chưa công bố thì bỏ qua sàn và trận; còn lại xếp sàn theo ngày, thứ tự hiển thị rồi id.
  const orderedSlots = notPublished
    ? []
    : [...input.slots].sort(
        (a, b) =>
          a.dayNumber - b.dayNumber ||
          a.displayOrder - b.displayOrder ||
          a.id - b.id,
      );
  // Bước 2: mỗi sàn nhận các trận của nó theo hàng chờ. Trận trỏ tới sàn không còn trong danh sách (đã xóa mềm) bị bỏ.
  for (const slot of orderedSlots) {
    const queue = input.rows
      .filter((row) => row.slotId === slot.id && row.queuePosition !== null)
      .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
    const matches = queue.map((row) => {
      const start = getPlannedStartMinutes(slot, row.queuePosition ?? 0);
      if (row.match.status === 'FIGHTING') liveMatchIds.push(row.match.id);
      return { ...row.match, time: formatMinutesAsTime(start) };
    });
    // Bước 3: giờ kết thúc = giờ bắt đầu trận cuối + phút mỗi trận; sàn trống thì bằng giờ bắt đầu sàn.
    const lastRow = queue.at(-1);
    const endMinutes = lastRow
      ? getPlannedStartMinutes(slot, lastRow.queuePosition ?? 0) +
        slot.matchMinutes
      : parseTimeToMinutes(slot.startTime);
    const slotView = {
      id: slot.id,
      name: slot.name,
      start_time: slot.startTime.slice(0, 5),
      end_time: formatMinutesAsTime(endMinutes),
      match_minutes: slot.matchMinutes,
      matches,
    };
    const day = days.find((item) => item.day === slot.dayNumber);
    if (day) day.slots.push(slotView);
    else days.push({ day: slot.dayNumber, date: slot.date, slots: [slotView] });
  }
  return {
    event: {
      id: event.id,
      name: event.name,
      start_time: event.startTime.toISOString(),
      status: event.status,
      schedule_published_at: event.schedulePublishedAt?.toISOString() ?? null,
    },
    not_published: notPublished,
    live_match_ids: liveMatchIds,
    days,
  };
}

// Chỗ của một trận trong bảng nháp: sàn, ngày, giờ bắt đầu và kết thúc dự kiến (phút từ 0 giờ).
interface IPlacement {
  slot: IWarningSlot;
  start: number;
  end: number;
}

// Giờ dự kiến của mọi trận trong hàng chờ nháp, theo id trận.
function placeMatches(slots: IWarningSlot[]): Map<number, IPlacement> {
  const placements = new Map<number, IPlacement>();
  for (const slot of slots) {
    slot.queue.forEach((matchId, position) => {
      const start = getPlannedStartMinutes(slot, position);
      placements.set(matchId, {
        slot,
        start,
        end: start + slot.matchMinutes,
      });
    });
  }
  return placements;
}

// Trận KO có trận nguồn chưa xếp sàn, xếp ở ngày sau, hoặc bắt đầu trước khi trận nguồn kết thúc. Bỏ trận đã đấu.
function findDependencyWarnings(
  matches: IWarningMatch[],
  placements: Map<number, IPlacement>,
): string[] {
  const byId = new Map(matches.map((match) => [match.id, match]));
  const warnings: string[] = [];
  for (const match of matches) {
    const placement = placements.get(match.id);
    if (!placement || match.status === 'FINISHED') continue;
    for (const feederId of match.feederMatchIds) {
      const feeder = byId.get(feederId);
      if (!feeder || feeder.status === 'FINISHED') continue;
      const source = placements.get(feederId);
      if (!source) {
        warnings.push(
          `${match.label}: trận nguồn ${feeder.label} chưa xếp sàn`,
        );
      } else if (source.slot.dayNumber > placement.slot.dayNumber) {
        warnings.push(
          `${match.label}: trận nguồn ${feeder.label} xếp ở ngày sau`,
        );
      } else if (
        source.slot.dayNumber === placement.slot.dayNumber &&
        placement.start < source.end
      ) {
        warnings.push(
          `${match.label}: bắt đầu trước khi trận nguồn ${feeder.label} kết thúc`,
        );
      }
    }
  }
  return warnings;
}

// Cùng một VĐV có hai trận chồng giờ ở hai sàn cùng ngày (kể cả khác hạng mục). Bỏ trận đã đấu.
function findOverlapWarnings(
  matches: IWarningMatch[],
  placements: Map<number, IPlacement>,
): string[] {
  const byAthlete = new Map<
    number,
    { match: IWarningMatch; placement: IPlacement }[]
  >();
  for (const match of matches) {
    const placement = placements.get(match.id);
    if (match.status === 'FINISHED' || !placement) continue;
    for (const athleteId of new Set(match.athleteIds)) {
      const placed = byAthlete.get(athleteId) ?? [];
      placed.push({ match, placement });
      byAthlete.set(athleteId, placed);
    }
  }
  const warnings: string[] = [];
  const reported = new Set<string>();
  for (const placed of byAthlete.values()) {
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const [first, second] = [placed[i], placed[j]];
        const [a, b] = [first.placement, second.placement];
        const key = `${Math.min(first.match.id, second.match.id)}:${Math.max(first.match.id, second.match.id)}`;
        const overlaps =
          a.slot.id !== b.slot.id &&
          a.slot.dayNumber === b.slot.dayNumber &&
          a.start < b.end &&
          b.start < a.end;
        if (!overlaps || reported.has(key)) continue;
        reported.add(key);
        warnings.push(
          `${first.match.label} và ${second.match.label}: cùng VĐV, chồng giờ ở ${a.slot.name} và ${b.slot.name}`,
        );
      }
    }
  }
  return warnings;
}

// Sàn có hàng chờ dài hơn số trận tối đa, hoặc dự kiến kết thúc sau 24:00. Tên sàn kèm ngày vì các ngày trùng tên sàn.
function findOverloadWarnings(slots: IWarningSlot[]): string[] {
  const warnings: string[] = [];
  for (const slot of slots) {
    const name = `${slot.name} (ngày ${slot.dayNumber})`;
    if (slot.maxMatches !== null && slot.queue.length > slot.maxMatches) {
      warnings.push(
        `${name}: ${slot.queue.length} trận, vượt mức tối đa ${slot.maxMatches}`,
      );
    }
    if (slot.queue.length === 0) continue;
    const lastEnd =
      getPlannedStartMinutes(slot, slot.queue.length - 1) + slot.matchMinutes;
    if (lastEnd > MINUTES_PER_DAY) {
      warnings.push(`${name}: dự kiến kết thúc sau 24:00`);
    }
  }
  return warnings;
}

// Hạng mục còn trận chưa xong chưa xếp sàn: một dòng mỗi hạng mục, theo thứ tự trận đầu vào.
function findUnscheduledWarnings(
  matches: IWarningMatch[],
  placements: Map<number, IPlacement>,
): string[] {
  const counts = new Map<number, { name: string; count: number }>();
  for (const match of matches) {
    if (match.status === 'FINISHED' || placements.has(match.id)) continue;
    const entry = counts.get(match.categoryId) ?? {
      name: match.categoryName,
      count: 0,
    };
    entry.count++;
    counts.set(match.categoryId, entry);
  }
  return [...counts.values()].map(
    ({ name, count }) => `${name}: còn ${count} trận chưa xếp sàn`,
  );
}

// Nhóm các sàn đã sắp theo ngày thành từng mảng liên tiếp.
function groupByDay<T extends { dayNumber: number }>(sorted: T[]): T[][] {
  const groups: T[][] = [];
  for (const item of sorted) {
    const last = groups.at(-1);
    if (last && last[0].dayNumber === item.dayNumber) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

// Hai danh sách id giống nhau cả thứ tự.
function sameOrder(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
