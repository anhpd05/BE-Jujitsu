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
  IBreakTimer,
  IClock,
  IMedical,
  IMedicalBoth,
  ICornerStats,
  IJudgeSeat,
  ILiveJudgeEntry,
  IMatchDetail,
  IMatchRecords,
  IMatchResult,
  IMatchSnapshot,
  IMatchView,
  IOutboxAbort,
  IOutboxOpen,
  IRoundTimer,
  IScoreLiveRound,
  JudgePos,
  MedicalView,
  ScoreSheet,
  ViewRound,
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
  openId: string,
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
      open_id: openId,
      result: null,
    },
    timer: newRoundTimer(1, match.round_seconds),
    medical: newMedical(),
    audit: [auditEntry(now, `Vào chấm trận #${match.bout ?? '?'}`)],
    sheets: {},
    live: {},
    pending: [],
  };
}

// Quỹ y tế đỏ, xanh đầy; khối hai góc đủ giờ, chưa chạy.
export function newMedical(): IMedical {
  return {
    medicalRed: stoppedSubClock(MEDICAL_SECONDS),
    medicalBlue: stoppedSubClock(MEDICAL_SECONDS),
    medicalBoth: stoppedBothClock(),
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
      visible: false,
      frozenRemaining: null,
    },
  };
}

// Đọc JSON đồng hồ hiệp trong Redis; dữ liệu cũ thiếu `visible`, `frozenRemaining` của nghỉ giữa hiệp thì mặc định
// (popup ẩn, không đứng số).
export function parseRoundTimer(json: string): IRoundTimer {
  const stored = JSON.parse(json) as Omit<IRoundTimer, 'breakTimer'> & {
    breakTimer: Omit<IBreakTimer, 'visible' | 'frozenRemaining'> &
      Partial<Pick<IBreakTimer, 'visible' | 'frozenRemaining'>>;
  };
  return {
    ...stored,
    breakTimer: {
      ...stored.breakTimer,
      visible: stored.breakTimer.visible ?? false,
      frozenRemaining: stored.breakTimer.frozenRemaining ?? null,
    },
  };
}

// Đọc JSON y tế trong Redis; dữ liệu cũ chưa có khối hai góc thì dựng mặc định.
export function parseMedical(json: string): IMedical {
  const stored = JSON.parse(json) as Omit<IMedical, 'medicalBoth'> &
    Partial<Pick<IMedical, 'medicalBoth'>>;
  return { ...stored, medicalBoth: stored.medicalBoth ?? stoppedBothClock() };
}

// Đồng hồ đứng, chưa chạy giây nào.
function stoppedClock(seconds: number): IClock {
  return { durationSeconds: seconds, lastStartedAt: null, accumulated: 0 };
}

// Đồng hồ phụ (ném ngã, y tế) có cờ isRunning như MMA.
function stoppedSubClock(seconds: number): IClock & { isRunning: boolean } {
  return { ...stoppedClock(seconds), isRunning: false };
}

function stoppedBothClock(): IMedicalBoth {
  return {
    durationSeconds: MEDICAL_SECONDS,
    lastStartedAt: null,
    isRunning: false,
  };
}

// Dừng đồng hồ phụ: dồn thời gian đã chạy vào accumulated, isRunning false.
export function stopSubClock(
  clock: IClock & { isRunning: boolean },
  now: number,
): IClock & { isRunning: boolean } {
  return { ...foldElapsed(clock, now, null), isRunning: false };
}

// Takedown về 0 và đứng (đóng popup).
export function resetTakedown(
  takedown: IRoundTimer['takedown'],
): IRoundTimer['takedown'] {
  return { ...takedown, accumulated: 0, lastStartedAt: null, isRunning: false };
}

// Nghỉ giữa hiệp dừng và đóng popup (hết giờ, bắt đầu hiệp, kết thúc trận).
export function closeBreak(breakTimer: IBreakTimer): IBreakTimer {
  return {
    ...breakTimer,
    isRunning: false,
    lastStartedAt: null,
    visible: false,
    frozenRemaining: null,
  };
}

// Đồng hồ chính đang chạy → tạm dừng tại `now`; không chạy → null.
export function pauseMainTimer(
  timer: IRoundTimer,
  now: number,
): IRoundTimer | null {
  if (timer.status !== 'RUNNING') return null;
  return {
    ...timer,
    status: 'PAUSED',
    mainTimer: foldElapsed(timer.mainTimer, now, null),
  };
}

// Chốt đồng hồ hiệp khi rời hiệp (kết thúc trận, sang hiệp phụ): đồng hồ chính đang chạy thì dừng, takedown về 0,
// nghỉ giữa hiệp dừng và đóng.
export function settleRoundTimer(timer: IRoundTimer, now: number): IRoundTimer {
  return {
    ...(pauseMainTimer(timer, now) ?? timer),
    takedown: resetTakedown(timer.takedown),
    breakTimer: closeBreak(timer.breakTimer),
  };
}

// Dừng mọi khối y tế đang chạy (kết thúc trận); không khối nào chạy → null.
export function stopAllMedical(
  medical: IMedical,
  now: number,
): IMedical | null {
  const { medicalRed, medicalBlue, medicalBoth } = medical;
  if (!medicalRed.isRunning && !medicalBlue.isRunning && !medicalBoth.isRunning)
    return null;
  // Chỉ gấp khối đang chạy: khối đã dừng giữ nguyên quỹ đã dùng (bàn có thể vừa giảm quỹ xuống dưới mức đã dùng).
  return {
    medicalRed: medicalRed.isRunning
      ? stopSubClock(medicalRed, now)
      : medicalRed,
    medicalBlue: medicalBlue.isRunning
      ? stopSubClock(medicalBlue, now)
      : medicalBlue,
    medicalBoth: { ...medicalBoth, isRunning: false, lastStartedAt: null },
  };
}

// Dồn thời gian đã chạy vào accumulated, rồi đặt mốc bắt đầu mới (null = đứng).
export function foldElapsed(
  clock: IClock,
  now: number,
  lastStartedAt: number | null,
): IClock {
  const elapsed =
    clock.lastStartedAt === null ? 0 : (now - clock.lastStartedAt) / 1000;
  return {
    ...clock,
    accumulated: Math.min(clock.accumulated + elapsed, clock.durationSeconds),
    lastStartedAt,
  };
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
    open_id: detail.open_id,
    result: detail.result === null ? '' : JSON.stringify(detail.result),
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
    open_id: hash.open_id ?? '',
    result: hash.result ? (JSON.parse(hash.result) as IMatchResult) : null,
  };
}

// ── Ghép các khóa thành hình dạng FE ──

// Đồng hồ FE đếm bằng `rem − (now − t0) / 1000` với t0 chỉ có khi chạy; nên rem = durationSeconds − accumulated.
// Ghế J1–J3 luôn đủ; `online`: máy giám định của ghế đang nối socket. Hiệp đã duyệt lấy điểm từ score:live (ghế đã
// gỡ vẫn còn điểm), hiệp chưa duyệt lấy phiếu của ghế đang ngồi.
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
    const live = records.live[round];
    const view: ViewRound = live ? { display: live.confirmed } : {};
    if (live) {
      for (const entry of Object.values(live.judges))
        view[judgePos(entry.position)] = liveSheet(entry, 'approved');
      for (const entry of Object.values(live.skipped))
        view[judgePos(entry.position)] = liveSheet(entry, 'skipped');
    } else {
      for (const position of positions) {
        const seat = seatAt(position);
        const sheet = seat && records.sheets[round]?.[seat.judgeId];
        if (sheet) view[judgePos(position)] = toViewSheet(sheet);
      }
    }
    rounds[roundKey(detail, round)] = view;
  }
  return {
    matchId: String(records.matchId),
    roundCount: detail.max_round,
    base: timer.mainTimer.durationSeconds,
    rem: timer.mainTimer.durationSeconds - timer.mainTimer.accumulated,
    status: timer.status,
    t0: running ? timer.mainTimer.lastStartedAt : null,
    round: detail.current_round,
    timerRound: detail.timer_round,
    otUsed: detail.has_ot,
    ot: detail.ot_round !== null && detail.timer_round === detail.ot_round,
    // t0 của nghỉ giữa hiệp có thể ở tương lai (5 giây chờ nghỉ tự chạy): FE chưa hiện khi now < t0.
    brk: {
      on: timer.breakTimer.isRunning,
      base: timer.breakTimer.durationSeconds,
      t0: timer.breakTimer.isRunning ? timer.breakTimer.lastStartedAt : null,
      rem: timer.breakTimer.durationSeconds,
      shown: timer.breakTimer.visible,
      frozen: timer.breakTimer.frozenRemaining,
    },
    td: {
      on: timer.takedown.isRunning,
      base: timer.takedown.durationSeconds,
      t0: timer.takedown.isRunning ? timer.takedown.lastStartedAt : null,
      rem: timer.takedown.durationSeconds - timer.takedown.accumulated,
    },
    med: {
      red: toMedical(medical.medicalRed),
      blue: toMedical(medical.medicalBlue),
      both: {
        base: medical.medicalBoth.durationSeconds,
        on: medical.medicalBoth.isRunning,
        t0: medical.medicalBoth.isRunning
          ? medical.medicalBoth.lastStartedAt
          : null,
      },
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
    ended: detail.status === 'ENDED',
    result: detail.result,
  };
}

// Khóa hiệp trên màn hình: hiệp phụ là "OT" (FE tách điểm hiệp phụ khỏi tổng các hiệp chính).
function roundKey(detail: IMatchDetail, round: number): string {
  return round === detail.ot_round ? 'OT' : String(round);
}

export function judgePos(position: number): JudgePos {
  return `J${position}` as JudgePos;
}

// Phiếu đang chấm mà từng nộp (giám định mở lại để sửa, `submitted_at` giữ như MMA): bàn duyệt hiệp thì venue tính bản
// hiện tại của phiếu này, nên view đánh dấu `resubmit` để bàn thấy trước.
function toViewSheet(sheet: ScoreSheet): ViewSheet {
  const state =
    sheet.approved === 'true'
      ? 'approved'
      : sheet.submitted === 'true'
        ? 'sent'
        : 'scoring';
  const view: ViewSheet = {
    red: cornerStats(sheet, 'red'),
    blue: cornerStats(sheet, 'blue'),
    state,
  };
  if (state === 'scoring' && Number(sheet.submitted_at) > 0)
    view.resubmit = true;
  return view;
}

// Ghế trong score:live; ghế được duyệt mang điểm thắng đã chốt (bàn có thể đã sửa bằng score_edit).
function liveSheet(
  entry: ILiveJudgeEntry,
  state: 'approved' | 'skipped',
): ViewSheet {
  const sheet = liveFields(entry);
  const view: ViewSheet = {
    red: cornerStats(sheet, 'red'),
    blue: cornerStats(sheet, 'blue'),
    state,
  };
  if (state === 'approved')
    view.win = {
      red: Number(sheet.red_winning_score) || 0,
      blue: Number(sheet.blue_winning_score) || 0,
    };
  return view;
}

// Một ghế trong score:live: chép trường điểm red_* / blue_* từ phiếu, kèm ghế và tên (như MMA).
export function liveEntry(
  seat: IJudgeSeat,
  sheet: ScoreSheet,
): ILiveJudgeEntry {
  const entry: ILiveJudgeEntry = {
    position: seat.position,
    name: seat.name || `Giám định ${judgePos(seat.position)}`,
  };
  for (const [field, value] of Object.entries(sheet))
    if (field.startsWith('red_') || field.startsWith('blue_'))
      entry[field] = value;
  return entry;
}

// Phần trường điểm của một ghế trong score:live, dạng HASH phiếu.
export function liveFields(entry: ILiveJudgeEntry): ScoreSheet {
  const sheet: ScoreSheet = {};
  for (const [field, value] of Object.entries(entry))
    if (field.startsWith('red_') || field.startsWith('blue_'))
      sheet[field] = String(value);
  return sheet;
}

// Đọc giá trị field `<round>` của score:live (chỉ venue ghi, luôn JSON.stringify của IScoreLiveRound).
export function parseLiveRounds(
  hash: Record<string, string>,
): Record<number, IScoreLiveRound> {
  const live: Record<number, IScoreLiveRound> = {};
  for (const [round, json] of Object.entries(hash))
    live[Number(round)] = JSON.parse(json) as IScoreLiveRound;
  return live;
}

// Y tế đỏ / xanh: `used` = đã trừ vào quỹ trước lần chạy hiện tại; FE tự trừ thêm (now − t0) khi `on`.
function toMedical(clock: IClock & { isRunning: boolean }): MedicalView {
  return {
    base: clock.durationSeconds,
    used: clock.accumulated,
    on: clock.isRunning,
    t0: clock.isRunning ? clock.lastStartedAt : null,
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
    body: { openId, match: matchSnapshot(dayPackage, match) },
  };
}

// Đầu judgeId của giải `eventId` (như generateJudgeId của MMA: ju_<T = TTTTC>_<eventId>_<8 hex>). PIN, yêu cầu ghép
// tạo ở giải trước khi bàn đổi giải không mang đầu này nên bị từ chối: đổi giải thì giám định ghép PIN lại.
export function judgeIdPrefix(eventId: number | null): string {
  return `ju_T_${eventId}_`;
}

// Lệnh "hủy mở trận" cho writer khi bàn rời sàn: cùng openId với lệnh open của lần mở đó.
export function abortCommand(openId: string, matchId: number): IOutboxAbort {
  return { kind: 'abort', matchId, body: { openId } };
}

// Thông tin trận gửi kèm lệnh open, finish (writer dùng khi trận chưa có hồ sơ ở scoring).
export function matchSnapshot(
  dayPackage: IDayPackage,
  match: IDayPackageMatch,
): IMatchSnapshot {
  return {
    eventId: dayPackage.event_id,
    bout: match.bout,
    category: match.category_name,
    round: match.round_label,
    red: toSnapshotSide(match.red),
    blue: toSnapshotSide(match.blue),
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
