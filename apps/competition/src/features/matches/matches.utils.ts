import type { IDayPackageSide } from '@org/messaging/scoring-competition.contract';
import { formatAgeGroup } from '../categories/category-order';
import type { IPublicScheduleSide } from '../schedules/types/schedules.types';
import type { Registration } from '../registrations/entities/registration.entity';
import type { Corner, Match, MatchResultType } from './entities/match.entity';
import type {
  IDayPackageRow,
  IMatchView,
  IPublicScheduleRow,
} from './types/matches.types';

// Hàm thuần dùng chung của trận: matches, brackets, schedules cùng gọi.

// Chữ của cách thắng hiện trên CMS (như mock FE `engine.ts`).
const RESULT_TEXTS: Record<MatchResultType, string> = {
  KO: 'KO',
  TKO: 'TKO',
  SUBMISSION: 'Khuất phục (Submission)',
  DECISION: 'Thắng điểm (Decision)',
  WALKOVER: 'Bỏ cuộc / xử thắng (W.O)',
};

// Nhãn vòng KO theo số vòng còn lại tới chung kết (0 là chung kết); sớm hơn Vòng 1/8 thì gọi "Vòng r".
const KNOCKOUT_ROUND_LABELS = ['Chung kết', 'Bán kết', 'Tứ kết', 'Vòng 1/8'];

/** Nhãn vòng: KO đếm ngược từ chung kết ("Chung kết", "Bán kết", "Tứ kết", "Vòng 1/8", còn lại "Vòng r"); RR "Vòng r". */
export function formatRoundLabel(
  isKnockout: boolean,
  totalRounds: number,
  roundNumber: number,
): string {
  if (!isKnockout) return `Vòng ${roundNumber}`;
  return (
    KNOCKOUT_ROUND_LABELS[totalRounds - roundNumber] ?? `Vòng ${roundNumber}`
  );
}

/** Số phút từ 0 giờ của `HH:MM` hoặc `HH:MM:SS` (cột `time` của Postgres trả `HH:MM:SS`); giây bỏ qua. */
export function parseTimeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Giờ bắt đầu dự kiến (phút từ 0 giờ) của trận ở vị trí `position` (từ 0) trong hàng chờ của sàn. */
export function getPlannedStartMinutes(
  slot: {
    startTime: string;
    delayMinutes: number;
    matchMinutes: number;
    restMinutes: number;
  },
  position: number,
): number {
  return (
    parseTimeToMinutes(slot.startTime) +
    slot.delayMinutes +
    position * (slot.matchMinutes + slot.restMinutes)
  );
}

/** `HH:MM` của số phút từ 0 giờ; qua nửa đêm thì quay về 00. */
export function formatMinutesAsTime(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Người của hồ sơ: bản chụp của giải nếu đã duyệt, chưa duyệt thì hồ sơ VĐV gốc (cả bộ, không gộp từng trường); hồ sơ
 * phải nạp quan hệ `athlete`. `year` là năm sinh, `'—'` khi chưa có ngày sinh.
 */
export function getRegistrationPerson(registration: Registration): {
  name: string;
  year: string;
} {
  const { name, dob } = registration.snapshot
    ? { name: registration.snapshot.full_name, dob: registration.snapshot.dob }
    : { name: registration.athlete.fullName, dob: registration.athlete.dob };
  return { name, year: dob ? dob.slice(0, 4) : '—' };
}

/** Response một trận (snake_case) như `MatchDTO` của FE; giờ, ngày, sàn lấy từ lịch đã công bố. */
export function toMatchResponse(view: IMatchView) {
  const { match, totalRounds, isKnockout } = view;
  const { category, slot } = match;
  return {
    id: match.id,
    event_id: match.eventId,
    category_id: match.categoryId,
    category_name: category.name,
    category_gender: category.gender,
    category_age_group: formatAgeGroup(category.ageMin, category.ageMax),
    category_published: category.bracketState === 'PUBLISHED',
    category_bracket: category.bracketState.toLowerCase(),
    bracket_rounds: totalRounds,
    round_number: match.roundNumber,
    round_label: formatRoundLabel(isKnockout, totalRounds, match.roundNumber),
    status: match.status,
    bye: match.status === 'BYE',
    round_robin: !isKnockout,
    bout: match.boutNumber,
    day: slot?.dayNumber ?? null,
    date: slot?.date ?? null,
    slot_id: match.slotId,
    slot_name: slot?.name ?? null,
    queue_position: match.queuePosition,
    time:
      slot && match.queuePosition !== null
        ? formatMinutesAsTime(getPlannedStartMinutes(slot, match.queuePosition))
        : null,
    red: toSideResponse(view, 'RED'),
    blue: toSideResponse(view, 'BLUE'),
    red_registration_id: match.redRegistrationId,
    blue_registration_id: match.blueRegistrationId,
    red_athlete_id: match.redRegistration?.athleteId ?? null,
    blue_athlete_id: match.blueRegistration?.athleteId ?? null,
    // Đợt 1 chưa có cột điểm (đợt chấm điểm thêm).
    score_red: 0,
    score_blue: 0,
    win_corner: match.winCorner,
    result_type: match.resultType,
    result_text: formatResultText(match),
    win_text: formatWinText(match),
    finish_round: match.finishRound,
    finish_time: match.finishTime,
    description: match.winMethodDesc,
  };
}

// Một góc của trận: người có mặt (tên, CLB, năm sinh, thắng/thua), hoặc chữ giữ chỗ khi góc chưa có người (BYE, chờ
// người thắng trận nguồn, chưa xác định).
function toSideResponse(view: IMatchView, corner: Corner) {
  const { match } = view;
  const registration =
    corner === 'RED' ? match.redRegistration : match.blueRegistration;
  if (registration) {
    const { name, year } = getRegistrationPerson(registration);
    const { club } = registration.athlete;
    const won = match.winCorner === corner;
    const lost =
      match.status === 'FINISHED' && match.winCorner !== null && !won;
    return {
      name,
      club: club.name,
      club_short: club.shortName,
      club_id: club.id,
      year,
      known: true,
      state: won ? 'win' : lost ? 'lose' : '',
    };
  }
  const placeholder = {
    club_short: '',
    club_id: null,
    year: '',
    known: false,
    state: 'tbd',
  };
  if (match.status === 'BYE' && corner === 'BLUE') {
    return {
      ...placeholder,
      name: 'Miễn đấu (BYE)',
      club: 'Đặc cách vào vòng sau',
    };
  }
  const feeder = corner === 'RED' ? view.feeders.red : view.feeders.blue;
  if (feeder) {
    const source =
      feeder.boutNumber !== null
        ? `Thắng trận #${feeder.boutNumber}`
        : 'Thắng trận (chưa có số)';
    return {
      ...placeholder,
      name: feeder.status === 'BYE' ? 'Đặc cách' : source,
      club: 'Chờ kết quả',
    };
  }
  return { ...placeholder, name: 'Chưa xác định', club: '' };
}

// Chữ cách thắng: trận xong theo loại kết quả, đang đấu "Đang diễn ra", chưa đấu "—".
function formatResultText(match: Match): string {
  if (match.status === 'FIGHTING') return 'Đang diễn ra';
  if (match.status !== 'FINISHED') return '—';
  return match.resultType
    ? RESULT_TEXTS[match.resultType]
    : 'Chưa xác định phương thức';
}

// Chữ góc thắng của trận đã xong.
function formatWinText(match: Match): string {
  if (match.status !== 'FINISHED') return '';
  if (match.winCorner === 'RED') return 'Đỏ thắng';
  if (match.winCorner === 'BLUE') return 'Xanh thắng';
  return 'Chưa có góc thắng';
}

/**
 * Đổi một trận sang dạng gói ngày cho scoring: các trường máy chấm cần (lấy từ toMatchResponse nên giống màn web) cộng số
 * hiệp, số giây mỗi hiệp của loại hình để chạy đồng hồ (ví dụ 2 hiệp × 180 giây).
 */
export function toDayPackageRow(view: IMatchView): IDayPackageRow {
  const response = toMatchResponse(view);
  const { discipline } = view.match.category;
  return {
    slotId: view.match.slotId,
    queuePosition: view.match.queuePosition,
    match: {
      id: response.id,
      bout: response.bout,
      category_name: response.category_name,
      round_label: response.round_label,
      status: response.status,
      round_count: discipline.roundCount,
      round_seconds: discipline.roundSeconds,
      red: toDayPackageSide(response.red),
      blue: toDayPackageSide(response.blue),
    },
  };
}

// Một góc trong gói ngày: tên, CLB, có người thật hay chỉ là chữ giữ chỗ (ví dụ "Thắng trận #3").
function toDayPackageSide(side: {
  name: string;
  club: string;
  known: boolean;
}): IDayPackageSide {
  return { name: side.name, club: side.club, known: side.known };
}

// Đổi một trận đã nạp quan hệ sang dạng lịch công khai: không lộ id hồ sơ, id VĐV; số trận nguồn chỉ có khi góc trống.
export function toPublicScheduleRow(view: IMatchView): IPublicScheduleRow {
  const { match, totalRounds, isKnockout } = view;
  const { category } = match;
  return {
    slotId: match.slotId,
    queuePosition: match.queuePosition,
    match: {
      id: match.id,
      bout: match.boutNumber,
      round_label: formatRoundLabel(isKnockout, totalRounds, match.roundNumber),
      category_name: category.name,
      discipline: category.discipline.name,
      gender: category.gender,
      weight_class: category.weightClass,
      age_group: formatAgeGroup(category.ageMin, category.ageMax),
      status: match.status,
      win_corner: match.winCorner,
      result_type: match.resultType,
      red: toPublicScheduleSide(match.redRegistration),
      blue: toPublicScheduleSide(match.blueRegistration),
      red_feeder_bout: match.redRegistration
        ? null
        : (view.feeders.red?.boutNumber ?? null),
      blue_feeder_bout: match.blueRegistration
        ? null
        : (view.feeders.blue?.boutNumber ?? null),
    },
  };
}

// Một góc của lịch công khai: người của hồ sơ kèm mã ngắn của CLB; góc chưa có hồ sơ thì null.
function toPublicScheduleSide(
  registration: Registration | null,
): IPublicScheduleSide | null {
  if (!registration) return null;
  const { name, year } = getRegistrationPerson(registration);
  return { name, year, club_short: registration.athlete.club.shortName };
}
