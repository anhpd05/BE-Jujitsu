// Hàm thuần dựng dữ liệu trận đang chấm và lệnh outbox; không đọc Redis, không gọi mạng.
// Dữ liệu trong Redis đặt tên theo hệ MMA (Docs/core-cham-diem.md mục 4.2, 6); toLiveView ghép lại thành hình dạng
// LiveState ở FE (features/scoring/live-scoring/model.ts) để màn hình không phải đổi.
import type {
  IDayPackage,
  IDayPackageMatch,
  IDayPackageSide,
} from '@org/messaging/scoring-competition.contract';
import {
  BREAK_SECONDS,
  JUDGE_SEAT_COUNT,
  MEDICAL_SECONDS,
  TAKEDOWN_SECONDS,
} from '../../common/constants';

// ── Dữ liệu trong Redis ──

type JudgePos = 'J1' | 'J2' | 'J3' | 'J4' | 'J5';
export type ClockStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED';

/** Ghế giám định trong `detail.judges`. */
type JudgeSeat = { pos: JudgePos; name: string; online: boolean };

/**
 * `venue:match:<id>:detail` (HASH, mọi giá trị là chuỗi): status LIVE | ENDED, current_round (hiệp đang chấm điểm),
 * timer_round (hiệp của đồng hồ), max_round (số hiệp chính), has_ot / ot_round (hiệp phụ), judges (JSON ghế).
 */
export interface IMatchDetail {
  status: 'LIVE' | 'ENDED';
  current_round: number;
  timer_round: number;
  max_round: number;
  has_ot: boolean;
  ot_round: number | null;
  judges: JudgeSeat[];
}

/**
 * Đồng hồ đếm theo mốc như MMA: còn lại = durationSeconds − (accumulated + (now − lastStartedAt) / 1000).
 * lastStartedAt (epoch ms của laptop) chỉ có khi đang chạy; accumulated là số giây đã chạy trước lần bấm gần nhất
 * (âm khi đã cộng thêm giây).
 */
export interface IClock {
  durationSeconds: number;
  lastStartedAt: number | null;
  accumulated: number;
}

/** `venue:match:<id>:R:<r>:timer` (STRING JSON): đồng hồ chính, ném ngã, nghỉ giữa hiệp của hiệp r. */
export interface IRoundTimer {
  status: ClockStatus;
  round: number;
  mainTimer: IClock;
  takedown: IClock & { isRunning: boolean };
  /** Như MMA: nghỉ giữa hiệp không có accumulated, mỗi lần bắt đầu đếm lại từ durationSeconds. */
  breakTimer: {
    isRunning: boolean;
    durationSeconds: number;
    lastStartedAt: number | null;
  };
}

/** `venue:match:<id>:medical` (STRING JSON): quỹ y tế mỗi góc, dùng chung cả trận. */
export interface IMedical {
  medicalRed: IClock & { isRunning: boolean };
  medicalBlue: IClock & { isRunning: boolean };
}

/** Một dòng `venue:match:<id>:audit` (LIST, mới nhất ở đầu). */
export interface IAuditEntry {
  at: string;
  actor: string;
  pos: string;
  message: string;
}

/** Đủ các khóa của một trận để dựng màn hình. */
export interface IMatchRecords {
  matchId: number;
  detail: IMatchDetail;
  timer: IRoundTimer;
  medical: IMedical;
  audit: IAuditEntry[];
}

// ── Hình dạng FE nhận qua socket: phần dùng chung của LiveState (bỏ step, judge, pin, pinPos, pair của từng tab) ──

type SubTimer = { on: boolean; base: number; t0: number | null; rem: number };
type Medical = { used: number; on: boolean; t0: number | null };
type LogLine = [time: string, actor: string, pos: string, message: string];

export interface ILiveView {
  matchId: string;
  /** Số hiệp chính của trận; lát kết thúc trận dùng để biết hiệp cuối. */
  roundCount: number;
  base: number;
  rem: number;
  status: ClockStatus;
  t0: number | null;
  round: number;
  otUsed: boolean;
  ot: boolean;
  brk: SubTimer;
  td: SubTimer;
  med: { red: Medical; blue: Medical };
  judges: JudgeSeat[];
  pending: never[];
  rounds: Record<string, Record<string, never>>;
  logs: LogLine[];
}

// ── Lệnh outbox: body đúng OpenMatchDto của writer (apps/scoring/.../dto/open-match.dto.ts) ──

export interface IOutboxOpen {
  kind: 'open';
  matchId: number;
  body: {
    openId: string;
    match: {
      eventId: number;
      bout: number | null;
      category: string;
      round: string;
      red: { name: string; club: string };
      blue: { name: string; club: string };
    };
  };
}

export type OutboxItem = IOutboxOpen;

// Trận còn mở được: chưa đấu (SCHEDULED) hoặc đang đấu dở trên cloud (FIGHTING); đủ hai góc.
export function canOpen(match: IDayPackageMatch): boolean {
  const openable = match.status === 'SCHEDULED' || match.status === 'FIGHTING';
  return openable && match.red.known && match.blue.known;
}

// Dữ liệu sạch khi vào chấm trận: hiệp 1, đồng hồ đủ giờ hiệp (IDLE), J1–J3 trống, nhật ký đúng một dòng.
export function newMatchRecords(
  match: IDayPackageMatch,
  now: Date,
): IMatchRecords {
  const seats = (['J1', 'J2', 'J3', 'J4', 'J5'] as const).slice(
    0,
    JUDGE_SEAT_COUNT,
  );
  return {
    matchId: match.id,
    detail: {
      status: 'LIVE',
      current_round: 1,
      timer_round: 1,
      max_round: match.round_count,
      has_ot: false,
      ot_round: null,
      judges: seats.map((pos) => ({ pos, name: '', online: false })),
    },
    timer: newRoundTimer(1, match.round_seconds),
    medical: {
      medicalRed: stoppedSubClock(MEDICAL_SECONDS),
      medicalBlue: stoppedSubClock(MEDICAL_SECONDS),
    },
    audit: [auditEntry(now, `Vào chấm trận #${match.bout ?? '?'}`)],
  };
}

// Đồng hồ hiệp r chưa chạy, đủ `seconds` giây.
export function newRoundTimer(round: number, seconds: number): IRoundTimer {
  return {
    status: 'IDLE',
    round,
    mainTimer: stoppedClock(seconds),
    takedown: stoppedSubClock(TAKEDOWN_SECONDS),
    breakTimer: {
      isRunning: false,
      durationSeconds: BREAK_SECONDS,
      lastStartedAt: null,
    },
  };
}

// Đồng hồ đứng, chưa chạy giây nào.
function stoppedClock(seconds: number): IClock {
  return { durationSeconds: seconds, lastStartedAt: null, accumulated: 0 };
}

// Đồng hồ phụ (ném ngã, y tế) có cờ isRunning như MMA.
function stoppedSubClock(seconds: number): IClock & { isRunning: boolean } {
  return { ...stoppedClock(seconds), isRunning: false };
}

// Dòng nhật ký mặc định do trọng tài chính bấm.
export function auditEntry(
  now: Date,
  message: string,
  actor = 'Trọng tài chính',
  pos = '—',
): IAuditEntry {
  return { at: clockText(now), actor, pos, message };
}

// ── Chuyển giữa HASH detail (chuỗi) và IMatchDetail ──

export function detailToHash(detail: IMatchDetail): Record<string, string> {
  return {
    status: detail.status,
    current_round: String(detail.current_round),
    timer_round: String(detail.timer_round),
    max_round: String(detail.max_round),
    has_ot: String(detail.has_ot),
    ot_round: detail.ot_round === null ? '' : String(detail.ot_round),
    judges: JSON.stringify(detail.judges),
  };
}

// HASH rỗng (trận chưa có) → null. Chỉ LiveService ghi khóa này, luôn qua detailToHash.
export function hashToDetail(
  hash: Record<string, string>,
): IMatchDetail | null {
  if (!hash.status) return null;
  return {
    status: hash.status as IMatchDetail['status'],
    current_round: Number(hash.current_round),
    timer_round: Number(hash.timer_round),
    max_round: Number(hash.max_round),
    has_ot: hash.has_ot === 'true',
    ot_round: hash.ot_round ? Number(hash.ot_round) : null,
    judges: JSON.parse(hash.judges) as JudgeSeat[],
  };
}

// ── Ghép các khóa thành hình dạng FE ──

// Đồng hồ FE đếm bằng `rem − (now − t0) / 1000` với t0 chỉ có khi chạy; nên rem = durationSeconds − accumulated.
export function toLiveView(records: IMatchRecords): ILiveView {
  const { detail, timer, medical } = records;
  const running = timer.status === 'RUNNING';
  const rounds: ILiveView['rounds'] = {};
  for (let round = 1; round <= detail.current_round; round++)
    rounds[round] = {};
  return {
    matchId: String(records.matchId),
    roundCount: detail.max_round,
    base: timer.mainTimer.durationSeconds,
    rem: timer.mainTimer.durationSeconds - timer.mainTimer.accumulated,
    status: timer.status,
    t0: running ? timer.mainTimer.lastStartedAt : null,
    round: detail.current_round,
    otUsed: detail.has_ot,
    ot: detail.ot_round !== null && detail.timer_round === detail.ot_round,
    brk: {
      on: timer.breakTimer.isRunning,
      base: timer.breakTimer.durationSeconds,
      t0: timer.breakTimer.lastStartedAt,
      rem: timer.breakTimer.durationSeconds,
    },
    td: {
      on: timer.takedown.isRunning,
      base: timer.takedown.durationSeconds,
      t0: timer.takedown.lastStartedAt,
      rem: timer.takedown.durationSeconds - timer.takedown.accumulated,
    },
    med: {
      red: toMedical(medical.medicalRed),
      blue: toMedical(medical.medicalBlue),
    },
    judges: detail.judges,
    pending: [],
    rounds,
    logs: records.audit.map((entry) => [
      entry.at,
      entry.actor,
      entry.pos,
      entry.message,
    ]),
  };
}

function toMedical(clock: IClock & { isRunning: boolean }): Medical {
  return {
    used: clock.accumulated,
    on: clock.isRunning,
    t0: clock.lastStartedAt,
  };
}

// Lệnh "mở trận" cho writer, thông tin trận lấy từ gói ngày.
export function openCommand(
  dayPackage: IDayPackage,
  match: IDayPackageMatch,
  openId: string,
): IOutboxOpen {
  return {
    kind: 'open',
    matchId: match.id,
    body: {
      openId,
      match: {
        eventId: dayPackage.event_id,
        bout: match.bout,
        category: match.category_name,
        round: match.round_label,
        red: toSnapshotSide(match.red),
        blue: toSnapshotSide(match.blue),
      },
    },
  };
}

function toSnapshotSide(side: IDayPackageSide) {
  return { name: side.name, club: side.club };
}

// Giờ máy laptop dạng "HH:MM:SS" cho nhật ký.
function clockText(now: Date): string {
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}
