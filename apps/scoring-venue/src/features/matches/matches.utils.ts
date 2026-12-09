// Hàm thuần của feature matches mà nhiều service cùng dùng: dựng dữ liệu trận mới, đổi HASH detail, phiếu mặc định,
// ghép các khóa Redis (tên theo MMA) thành hình dạng LiveState ở FE (features/scoring/live-scoring/model.ts) để màn
// hình không phải đổi, lệnh outbox, dòng nhật ký. Không đọc Redis, không gọi mạng.
import type {
  IDayPackage,
  IDayPackageMatch,
  IDayPackageSide,
} from '@org/messaging/scoring-competition.contract';
import {
  AUDIT_LIMIT,
  BREAK_SECONDS,
  CORNERS,
  COUNTER_FIELDS,
  JUDGE_SEAT_COUNT,
  matchAuditKey,
  MEDICAL_SECONDS,
  TAKEDOWN_SECONDS,
} from '../../common/constants';
import type {
  Corner,
  CounterField,
  IAuditEntry,
  IClock,
  ICornerStats,
  IJudgeSeat,
  IMatchDetail,
  IMatchRecords,
  IMatchView,
  IOutboxOpen,
  IRoundTimer,
  JudgePos,
  MedicalView,
  ScoreSheet,
  ViewSheet,
} from './types/matches.types';

// Trận còn mở được: chưa đấu (SCHEDULED) hoặc đang đấu dở trên cloud (FIGHTING); đủ hai góc.
export function canOpen(match: IDayPackageMatch): boolean {
  const openable = match.status === 'SCHEDULED' || match.status === 'FIGHTING';
  return openable && match.red.known && match.blue.known;
}

// Dữ liệu sạch khi vào chấm trận: hiệp 1, đồng hồ đủ giờ hiệp (IDLE), chưa ghế nào, nhật ký đúng một dòng.
export function newMatchRecords(
  match: IDayPackageMatch,
  now: Date,
): IMatchRecords {
  return {
    matchId: match.id,
    detail: {
      status: 'LIVE',
      current_round: 1,
      timer_round: 1,
      max_round: match.round_count,
      has_ot: false,
      ot_round: null,
      judges: [],
    },
    timer: newRoundTimer(1, match.round_seconds),
    medical: {
      medicalRed: stoppedSubClock(MEDICAL_SECONDS),
      medicalBlue: stoppedSubClock(MEDICAL_SECONDS),
    },
    audit: [auditEntry(now, `Vào chấm trận #${match.bout ?? '?'}`)],
    sheets: {},
    pending: [],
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

// HASH rỗng (trận chưa có) → null. Chỉ venue ghi khóa này, luôn qua detailToHash.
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
    judges: JSON.parse(hash.judges) as IJudgeSeat[],
  };
}

// ── Ghép các khóa thành hình dạng FE ──

// Đồng hồ FE đếm bằng `rem − (now − t0) / 1000` với t0 chỉ có khi chạy; nên rem = durationSeconds − accumulated.
// Ghế J1–J3 luôn đủ; `online`: máy giám định của ghế đang nối socket.
export function toMatchView(
  records: IMatchRecords,
  online: ReadonlySet<string>,
): IMatchView {
  const { detail, timer, medical } = records;
  const running = timer.status === 'RUNNING';
  const seatAt = (position: number) =>
    detail.judges.find((seat) => seat.position === position);
  const positions = Array.from({ length: JUDGE_SEAT_COUNT }, (_, i) => i + 1);
  const rounds: IMatchView['rounds'] = {};
  for (let round = 1; round <= detail.current_round; round++) {
    rounds[round] = {};
    for (const position of positions) {
      const seat = seatAt(position);
      const sheet = seat && records.sheets[round]?.[seat.judgeId];
      if (sheet) rounds[round][judgePos(position)] = toViewSheet(sheet);
    }
  }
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
    judges: positions.map((position) => {
      const seat = seatAt(position);
      return {
        pos: judgePos(position),
        name: seat ? seat.name || `Giám định ${judgePos(position)}` : '',
        online: !!seat && online.has(seat.judgeId),
      };
    }),
    pending: records.pending.map((request) => ({
      pos: judgePos(request.position),
      // Nhãn không lấy từ judgeId: judgeId là token socket của giám định, snapshot thì mọi tab đều nhận.
      name: `Máy chờ ghế ${judgePos(request.position)}`,
      at: clockText(new Date(request.requestedAt)).slice(0, 5),
      token: request.token,
    })),
    rounds,
    logs: records.audit.map((entry) => [
      entry.at,
      entry.actor,
      entry.pos,
      entry.message,
    ]),
  };
}

export function judgePos(position: number): JudgePos {
  return `J${position}` as JudgePos;
}

function toViewSheet(sheet: ScoreSheet): ViewSheet {
  return {
    red: cornerStats(sheet, 'red'),
    blue: cornerStats(sheet, 'blue'),
    state:
      sheet.approved === 'true'
        ? 'approved'
        : sheet.submitted === 'true'
          ? 'sent'
          : 'scoring',
  };
}

function toMedical(clock: IClock & { isRunning: boolean }): MedicalView {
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

// ── Phiếu điểm (SCORE_DEFAULTS của MMA, thêm red_/blue_finish_type) ──

// Phiếu mới của một ghế một hiệp: mọi trường 0, điểm thắng mặc định 10-10, chưa nộp, chưa duyệt.
export function defaultSheet(): ScoreSheet {
  const sheet: ScoreSheet = {};
  for (const corner of CORNERS) {
    for (const field of COUNTER_FIELDS) sheet[`${corner}_${field}`] = '0';
    sheet[`${corner}_finishes`] = '0';
    sheet[`${corner}_finish_type`] = '';
    sheet[`${corner}_technical_score`] = '0';
    sheet[`${corner}_winning_score`] = '10';
  }
  return {
    ...sheet,
    submitted: 'false',
    submitted_at: '0',
    approved: 'false',
    approved_at: '0',
  };
}

// Số đếm một góc của phiếu theo tên trường FE.
export function cornerStats(sheet: ScoreSheet, corner: Corner): ICornerStats {
  const num = (field: CounterField) =>
    parseInt(sheet[`${corner}_${field}`] ?? '0', 10) || 0;
  return {
    oob: num('out_of_bound'),
    minus: num('minus_point'),
    warn: num('warning'),
    plus2: num('plus_2point'),
    td: num('takedown'),
    str: num('striking'),
    fin: (sheet[`${corner}_finish_type`] ?? '') as ICornerStats['fin'],
  };
}

/** Phần của transaction Redis mà appendAudit cần (multi() tích lệnh vào chính nó). */
export interface IAuditWriter {
  lPush(key: string, element: string): unknown;
  lTrim(key: string, start: number, stop: number): unknown;
}

// Thêm một dòng nhật ký vào transaction (mới nhất ở đầu, giữ AUDIT_LIMIT dòng).
export function appendAudit(
  tx: IAuditWriter,
  matchId: number,
  message: string,
  pos = '—',
  actor = 'Trọng tài chính',
): void {
  tx.lPush(
    matchAuditKey(matchId),
    JSON.stringify(auditEntry(new Date(), message, actor, pos)),
  );
  tx.lTrim(matchAuditKey(matchId), 0, AUDIT_LIMIT - 1);
}
