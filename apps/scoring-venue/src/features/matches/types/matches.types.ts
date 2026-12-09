// Kiểu dữ liệu của feature matches (trận đang chấm trên laptop): khóa Redis đặt tên theo hệ MMA
// (Docs/core-cham-diem.md mục 4.2, 6; mã nguồn mma-be), hình dạng màn hình FE nhận qua socket, lệnh và mã từ chối.
import type {
  CORNERS,
  COUNTER_FIELDS,
  FINISH_TYPES,
  TIMER_EVENTS,
} from '../../../common/constants';

// ── Dữ liệu trong Redis ──

export type JudgePos = 'J1' | 'J2' | 'J3' | 'J4' | 'J5';
export type ClockStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED';

/** Ghế đã duyệt trong `detail.judges` (như on-approve-judge.js của MMA): position 1–3, judgeId, PIN đã dùng, tên. */
export interface IJudgeSeat {
  judgeId: string;
  position: number;
  pin: string;
  name: string;
}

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
  judges: IJudgeSeat[];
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

/** HASH phiếu `venue:match:<id>:R:<r>:J:<judgeId>:score` như lưu trong Redis (mọi giá trị là chuỗi). */
export type ScoreSheet = Record<string, string>;

/** Yêu cầu ghép ghế đang chờ bàn duyệt (`venue:pin-pending:<token>`). */
export interface IPinPending {
  token: string;
  judgeId: string;
  position: number;
  /** Giờ máy giám định gửi PIN (epoch ms); MMA không có, venue thêm để bàn hiện "gửi lúc". */
  requestedAt: number;
}

/** Phiên ghế giám định (`venue:judge-session:<judgeId>`). */
export interface IJudgeSession {
  judgeId: string;
  matchId: number;
  position: number;
}

/** Đủ các khóa của một trận để dựng màn hình. */
export interface IMatchRecords {
  matchId: number;
  detail: IMatchDetail;
  timer: IRoundTimer;
  medical: IMedical;
  audit: IAuditEntry[];
  /** Phiếu theo hiệp → judgeId (chỉ ghế đang ngồi, hiệp 1…current_round). */
  sheets: Record<number, Record<string, ScoreSheet>>;
  pending: IPinPending[];
}

// ── Phiếu điểm ──

export type Corner = (typeof CORNERS)[number];
export type CounterField = (typeof COUNTER_FIELDS)[number];
export type FinishType = (typeof FINISH_TYPES)[number];

/** Một lần bấm của giám định: đúng một trường, giá trị tuyệt đối. */
export interface IScoreUpdate {
  round: number;
  field: string;
  value: number | string;
}

/** Số đếm của một góc theo tên trường FE (Stats ở features/scoring/live-scoring/model.ts). */
export interface ICornerStats {
  oob: number;
  minus: number;
  warn: number;
  plus2: number;
  td: number;
  str: number;
  fin: '' | FinishType;
}

// ── Hình dạng FE nhận qua socket: phần dùng chung của LiveState (bỏ step, judge, pin, pinPos, pair của từng tab) ──

type SubTimer = { on: boolean; base: number; t0: number | null; rem: number };
export type MedicalView = { used: number; on: boolean; t0: number | null };
type LogLine = [time: string, actor: string, pos: string, message: string];
type ViewSeat = { pos: JudgePos; name: string; online: boolean };
type ViewPending = { pos: JudgePos; name: string; at: string; token: string };
export type ViewSheet = {
  red: ICornerStats;
  blue: ICornerStats;
  state: 'scoring' | 'sent' | 'approved';
};

export interface IMatchView {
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
  med: { red: MedicalView; blue: MedicalView };
  judges: ViewSeat[];
  pending: ViewPending[];
  rounds: Record<string, Partial<Record<JudgePos, ViewSheet>>>;
  logs: LogLine[];
}

/** Tình trạng hàng lệnh chờ lên cloud, bàn trọng tài chính hiện thành badge. */
export interface IOutboxStatus {
  pending: number;
  error: string | null;
}

/** Sự kiện `state` socket phát cho mọi tab: trận đang chấm (null nếu chưa mở), giờ server, tình trạng outbox. */
export interface IStateEvent {
  state: IMatchView | null;
  serverNow: number;
  outbox: IOutboxStatus;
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

// ── Lệnh đồng hồ ──

export type TimerEvent = (typeof TIMER_EVENTS)[number];

export type TimerCommand =
  | { type: 'timer_start' }
  | { type: 'timer_pause' }
  | { type: 'timer_reset' }
  | { type: 'timer_adjust'; seconds: number }
  | { type: 'timer_set_duration'; seconds: number };

/**
 * Đồng hồ mà nút trên màn hình đang nhắm: trận và hiệp FE đang hiển thị. Venue đối chiếu với trận, hiệp hiện hành
 * trước khi ghi, để lệnh bấm cho hiệp 1 không rơi vào hiệp 2 khi đồng hồ vừa chuyển hiệp.
 */
export interface ITimerTarget {
  matchId: number;
  round: number;
}

/** Đồng hồ mới + dòng nhật ký sau một lệnh hoặc khi hết giờ. */
export interface ITimerChange {
  timer: IRoundTimer;
  message: string;
}

// ── Mã từ chối, ack của lệnh socket ──

export type TimerRejectCode = 'CLOCK_RUNNING' | 'CLOCK_STOPPED';

export type SheetRejectCode =
  'SHEET_APPROVED' | 'SHEET_SUBMITTED' | 'SHEET_NOT_SUBMITTED';

export type JudgeRejectCode =
  | SheetRejectCode
  | 'NO_MATCH_OPEN'
  | 'PIN_INVALID'
  | 'PENDING_NOT_FOUND'
  | 'JUDGE_NOT_SEATED'
  | 'SEAT_TAKEN'
  | 'ROUND_STALE';

/** Ack lệnh đồng hồ. STALE_COMMAND: nút nhắm trận hoặc hiệp khác với đồng hồ hiện hành. */
export type TimerAck =
  | { ok: true }
  | {
      ok: false;
      code: TimerRejectCode | 'NO_MATCH_OPEN' | 'STALE_COMMAND';
    };

/** Ack lệnh ghép ghế / phiếu điểm. */
export type JudgeAck = { ok: true } | { ok: false; code: JudgeRejectCode };

/** Kết quả duyệt / từ chối: máy chờ (socketId) cần được báo, cùng ghế và judgeId của nó. */
export interface IPendingDecision {
  socketId: string;
  judgeId: string;
  position: number;
}
