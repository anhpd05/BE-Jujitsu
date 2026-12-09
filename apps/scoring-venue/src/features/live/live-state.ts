// Hàm thuần dựng trạng thái trận đang chấm và lệnh outbox; không đọc Redis, không gọi mạng.
import type {
  IDayPackage,
  IDayPackageMatch,
  IDayPackageSide,
} from '@org/messaging/scoring-competition.contract';
import {
  BREAK_SECONDS,
  CLOCK_STEP_SECONDS,
  JUDGE_SEAT_COUNT,
  TAKEDOWN_SECONDS,
} from '../../common/constants';

// ── Snapshot trận: cùng hình dạng phần dùng chung của LiveState ở FE (features/scoring/live-scoring/model.ts) ──
// Phần riêng từng tab (judge, pin, pinPos, pair) không nằm ở đây.

type JudgePos = 'J1' | 'J2' | 'J3' | 'J4' | 'J5';
type ClockStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED';
type SubTimer = {
  on: boolean;
  base: number;
  t0: number | null;
  rem: number;
};
type Medical = { used: number; on: boolean; t0: number | null };
type LogLine = [time: string, actor: string, pos: string, message: string];
type JudgeSeat = { pos: JudgePos; name: string; online: boolean };
type PendingPair = { pos: JudgePos; name: string; at: string };
type Stats = {
  oob: number;
  minus: number;
  warn: number;
  plus2: number;
  td: number;
  str: number;
  fin: '' | 'KO' | 'TKO' | 'SUB';
};
type ScoreState = 'scoring' | 'sent' | 'approved' | 'skipped';
type JudgeScore = { red: Stats; blue: Stats; state: ScoreState };
type RoundScores = { display?: boolean } & Partial<
  Record<JudgePos, JudgeScore>
>;

export interface ILiveSnapshot {
  matchId: string;
  /** Số hiệp chính của trận (gói ngày); FE chưa đọc, lát kết thúc trận dùng để biết hiệp cuối. */
  roundCount: number;
  base: number;
  rem: number;
  status: ClockStatus;
  t0: number | null;
  step: number;
  round: number;
  otUsed: boolean;
  ot: boolean;
  brk: SubTimer;
  td: SubTimer;
  med: { red: Medical; blue: Medical };
  judges: JudgeSeat[];
  pending: PendingPair[];
  rounds: Record<string, RoundScores>;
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

// Snapshot sạch khi vào chấm trận: đồng hồ đủ giờ hiệp, hiệp 1, J1–J3 trống, nhật ký đúng một dòng.
export function blankLiveState(
  match: IDayPackageMatch,
  now: Date,
): ILiveSnapshot {
  const seconds = match.round_seconds;
  const seats = (['J1', 'J2', 'J3', 'J4', 'J5'] as const).slice(
    0,
    JUDGE_SEAT_COUNT,
  );
  return {
    matchId: String(match.id),
    roundCount: match.round_count,
    base: seconds,
    rem: seconds,
    status: 'IDLE',
    t0: null,
    step: CLOCK_STEP_SECONDS,
    round: 1,
    otUsed: false,
    ot: false,
    brk: { on: false, base: BREAK_SECONDS, t0: null, rem: BREAK_SECONDS },
    td: { on: false, base: TAKEDOWN_SECONDS, t0: null, rem: TAKEDOWN_SECONDS },
    med: {
      red: { used: 0, on: false, t0: null },
      blue: { used: 0, on: false, t0: null },
    },
    judges: seats.map((pos) => ({ pos, name: '', online: false })),
    pending: [],
    rounds: { 1: {} },
    logs: [
      [
        clockText(now),
        'Trọng tài chính',
        '—',
        `Vào chấm trận #${match.bout ?? '?'}`,
      ],
    ],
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
