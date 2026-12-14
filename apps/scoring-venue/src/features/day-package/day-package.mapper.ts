// Hàm thuần đổi gói ngày (snake_case, id số) sang khuôn FE đọc (camelCase, id chuỗi). Không đọc Redis, không gọi mạng.
import type {
  IDayPackage,
  IDayPackageMatch,
  IDayPackageSide,
  IDayPackageSlot,
} from '@org/messaging/scoring-competition.contract';
import { MATCH_MINUTES } from '../../common/constants';
import { canOpen } from '../matches/matches.utils';
import type { IEventPackage } from './event-package.types';
import type {
  IMatCard,
  IMatCardNext,
  IVenueContext,
  IVenueMatch,
  IVenueSide,
} from './venue-dto.types';

const MINUTES_PER_DAY = 24 * 60;

// Mỗi sàn của gói ngày thành một thẻ ở màn chọn sàn, giữ thứ tự sàn trong gói. currentId: trận laptop đang chấm
// (venue:slot:match), null nếu chưa mở trận nào.
export function toMatCards(
  dayPackage: IDayPackage,
  currentId: number | null,
): IMatCard[] {
  return dayPackage.slots.map((slot) => toMatCard(slot, currentId));
}

// Trận trong gói ngày theo id (dạng gói, chưa đổi sang MatchDTO); không có thì null.
export function findPackageMatch(
  dayPackage: IDayPackage,
  matchId: number,
): IDayPackageMatch | null {
  const located = locateMatch(dayPackage, matchId);
  return located ? located.slot.matches[located.queueIndex] : null;
}

// Tìm trận theo id trong gói ngày; không có thì null.
export function findMatch(
  dayPackage: IDayPackage,
  matchId: number,
): IVenueMatch | null {
  const located = locateMatch(dayPackage, matchId);
  return located
    ? toVenueMatch(dayPackage, located.slot, located.queueIndex)
    : null;
}

// Trận đã ghi kết quả trên laptop (id trong `ended`) mang status FINISHED; gói ngày kéo trước khi đấu nên chưa biết.
export function markEnded(
  dayPackage: IDayPackage,
  ended: ReadonlySet<number>,
): IDayPackage {
  if (ended.size === 0) return dayPackage;
  return {
    ...dayPackage,
    slots: dayPackage.slots.map((slot) => ({
      ...slot,
      matches: slot.matches.map((match) =>
        ended.has(match.id) ? { ...match, status: 'FINISHED' } : match,
      ),
    })),
  };
}

// Trận chờ đấu mở được (SCHEDULED, đủ hai góc) đầu tiên đứng sau trận matchId trong cùng hàng sàn, dạng MatchDTO; hết
// hàng hoặc không có trận matchId thì null. Cùng bộ lọc với `next_match`, để popup báo trận kế đúng trận sẽ mở.
export function nextInQueue(
  dayPackage: IDayPackage,
  matchId: number,
): IVenueMatch | null {
  const next = locateNextOpenable(dayPackage, matchId);
  return next ? toVenueMatch(dayPackage, next.slot, next.queueIndex) : null;
}

// Như nextInQueue nhưng trả trận dạng gói (venue mở trận kế từ đây).
export function findNextPackageMatch(
  dayPackage: IDayPackage,
  matchId: number,
): IDayPackageMatch | null {
  const next = locateNextOpenable(dayPackage, matchId);
  return next ? next.slot.matches[next.queueIndex] : null;
}

// Giải và các ngày của lịch venue đang giữ cho GET /context và trả lời POST /event.
export function toVenueContext(eventPackage: IEventPackage): IVenueContext {
  return {
    eventId: String(eventPackage.event_id),
    eventName: eventPackage.event_name,
    publishedAt: eventPackage.published_at,
    days: eventPackage.days.map((day) => ({ day: day.day, date: day.date })),
  };
}

// Gói ngày chứa trận `matchId` (mỗi sàn thuộc một ngày nên trận nằm đúng một gói); không có thì null.
export function findDayOfMatch(
  eventPackage: IEventPackage,
  matchId: number,
): IDayPackage | null {
  return (
    eventPackage.days.find((day) => findPackageMatch(day, matchId) !== null) ??
    null
  );
}

// Chỉ xét trận đứng sau: trận đã đấu (FINISHED, BYE), trận chưa rõ hai góc và chính trận đó bị bỏ qua.
function locateNextOpenable(
  dayPackage: IDayPackage,
  matchId: number,
): { slot: IDayPackageSlot; queueIndex: number } | null {
  const located = locateMatch(dayPackage, matchId);
  if (!located) return null;
  const queueIndex = located.slot.matches.findIndex(
    (match, index) =>
      index > located.queueIndex &&
      match.status === 'SCHEDULED' &&
      canOpen(match),
  );
  return queueIndex === -1 ? null : { slot: located.slot, queueIndex };
}

// Đổi một sàn thành thẻ sàn: đếm trận theo trạng thái, chọn trận hiện trên thẻ, tính khung giờ.
function toMatCard(slot: IDayPackageSlot, currentId: number | null): IMatCard {
  const { matches } = slot;
  // Trận laptop đang chấm (chưa ghi kết quả) hiện trên thẻ trước; rồi trận đang đấu dở trên cloud (mở lại được); rồi
  // trận chờ đấu mở được (đủ hai góc) đầu hàng, cùng bộ lọc với next_match (sàn hết trận mở được thì null; trận thiếu
  // góc vẫn đếm vào waiting).
  const liveMatch = matches.find(
    (match) => match.id === currentId && match.status !== 'FINISHED',
  );
  const shownMatch =
    liveMatch ??
    matches.find((match) => match.status === 'FIGHTING') ??
    matches.find((match) => match.status === 'SCHEDULED' && canOpen(match));
  // Trận đang chấm trên laptop vẫn là SCHEDULED trong gói (gói kéo trước khi mở) nhưng đã rời hàng chờ.
  const waiting =
    countByStatus(matches, 'SCHEDULED') -
    (liveMatch?.status === 'SCHEDULED' ? 1 : 0);
  const startMinutes = parseClockMinutes(slot.start_time);
  // Khung giờ: từ giờ bắt đầu sàn tới lúc trận cuối xong nếu mỗi trận đúng MATCH_MINUTES phút.
  const endMinutes = startMinutes + matches.length * MATCH_MINUTES;
  return {
    slotId: String(slot.id),
    name: slot.name,
    timeRange: `${formatClock(startMinutes)} – ${formatClock(endMinutes)}`,
    total: matches.length,
    done: countByStatus(matches, 'FINISHED'),
    waiting,
    live: liveMatch !== undefined,
    next: shownMatch ? toMatCardNext(shownMatch) : null,
    timeline: {
      name: slot.name,
      start: startMinutes,
      count: matches.length,
      pace: MATCH_MINUTES,
      // Đã rời hàng chờ: đang chấm, đang đấu, đã đấu hoặc được miễn đấu (BYE).
      started: matches.length - waiting,
    },
  };
}

function toMatCardNext(match: IDayPackageMatch): IMatCardNext {
  return {
    id: String(match.id),
    bout: match.bout,
    category: match.category_name,
    round: match.round_label,
    red: toVenueSide(match.red),
    blue: toVenueSide(match.blue),
    // Gói ngày không mang cách thắng, nên venue chưa biết trận nào xử thắng do đối thủ vắng.
    walkover: false,
  };
}

// Đổi trận ở vị trí queueIndex của sàn thành MatchDTO của FE.
function toVenueMatch(
  dayPackage: IDayPackage,
  slot: IDayPackageSlot,
  queueIndex: number,
): IVenueMatch {
  const match = slot.matches[queueIndex];
  const plannedMinutes =
    parseClockMinutes(slot.start_time) + queueIndex * MATCH_MINUTES;
  return {
    id: String(match.id),
    eventId: String(dayPackage.event_id),
    // Gói ngày chỉ có tên hạng mục (không id, giới tính, lứa tuổi, thứ tự, trạng thái bảng đấu); màn chấm chỉ hiện tên,
    // nên các trường còn lại để giá trị trống hợp kiểu.
    categoryId: '',
    categoryName: match.category_name,
    categoryGender: null,
    categoryAgeGroup: '',
    categoryOrder: 0,
    categoryPublished: false,
    categoryBracket: 'none',
    // Gói ngày không mang cấu trúc nhánh đấu (số vòng của bảng, số thứ tự vòng, vòng tròn), chỉ có tên vòng.
    bracketRounds: 0,
    roundNumber: 0,
    roundLabel: match.round_label,
    status: match.status,
    bye: match.status === 'BYE',
    roundRobin: false,
    bout: match.bout,
    day: dayPackage.day,
    date: dayPackage.date,
    slotId: String(slot.id),
    slotName: slot.name,
    // Giờ dự kiến theo vị trí trong hàng: trận thứ n (từ 0) bắt đầu sau n × MATCH_MINUTES phút.
    time: formatClock(plannedMinutes),
    queuePosition: queueIndex + 1,
    red: toVenueSide(match.red),
    blue: toVenueSide(match.blue),
    // Gói ngày không có id hồ sơ đăng ký, id VĐV: FE chỉ dùng để lọc ở trang competition.
    redEntryId: null,
    blueEntryId: null,
    redAthleteId: null,
    blueAthleteId: null,
    // Kết quả chính thức nằm ở competition, gói ngày không mang theo: điểm 0, chưa có người thắng.
    scoreRed: 0,
    scoreBlue: 0,
    winCorner: null,
    resultType: null,
    resultText: '',
    winText: '',
    winMethod: null,
    finishRound: null,
    finishTime: null,
    // Gói ngày không ghi trọng tài; MatchDTO của competition cũng để null.
    referee: null,
  };
}

// Một góc của gói ngày thành Side của FE: CLB là unit; góc chưa có người thì state 'tbd'.
function toVenueSide(side: IDayPackageSide): IVenueSide {
  return {
    name: side.name,
    unit: side.club,
    unitShort: side.club,
    unitId: null, // gói ngày chỉ có tên CLB, không có id
    year: '', // gói ngày không có năm sinh VĐV
    known: side.known,
    state: side.known ? '' : 'tbd',
  };
}

// Tìm sàn chứa trận và vị trí của trận trong hàng chờ sàn đó.
function locateMatch(
  dayPackage: IDayPackage,
  matchId: number,
): { slot: IDayPackageSlot; queueIndex: number } | null {
  for (const slot of dayPackage.slots) {
    const queueIndex = slot.matches.findIndex((match) => match.id === matchId);
    if (queueIndex !== -1) return { slot, queueIndex };
  }
  return null;
}

function countByStatus(
  matches: IDayPackageMatch[],
  status: IDayPackageMatch['status'],
): number {
  return matches.filter((match) => match.status === status).length;
}

// "14:30" (competition cắt sẵn giờ:phút) thành số phút từ 0 giờ: 870.
function parseClockMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

// Số phút từ 0 giờ thành "HH:MM"; quá nửa đêm thì quay về 00:00 như đồng hồ.
function formatClock(totalMinutes: number): string {
  const minutesOfDay = totalMinutes % MINUTES_PER_DAY;
  const hours = Math.floor(minutesOfDay / 60);
  const minutes = minutesOfDay % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
