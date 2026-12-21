// Kiểu dữ liệu của feature matches (trận đang chấm trên laptop): khóa Redis đặt tên theo hệ MMA
// (Docs/core-cham-diem.md mục 4.2, 6; mã nguồn mma-be), hình dạng màn hình FE nhận qua socket, lệnh và mã từ chối.
import type {
  BREAK_EVENTS,
  CORNERS,
  COUNTER_FIELDS,
  FINISH_TYPES,
  MEDICAL_CORNERS,
  MEDICAL_EVENTS,
  RESULT_TYPES,
  TAKEDOWN_EVENTS,
  TIMER_EVENTS,
  WIN_CORNERS,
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
 * `venue:match:<id>:detail` (HASH, mọi giá trị là chuỗi): status LIVE | ENDED, current_round (hiệp đang chấm điểm,
 * tăng khi bàn duyệt), timer_round (hiệp của đồng hồ, tăng khi hết giờ), max_round (số hiệp chính), has_ot / ot_round
 * (hiệp phụ), judges (JSON ghế). Venue thêm so với MMA: open_id (mã lần mở trận, lệnh writer nào cũng gửi kèm),
 * result (JSON kết quả trận khi đã kết thúc).
 */
export interface IMatchDetail {
  status: 'LIVE' | 'ENDED';
  current_round: number;
  timer_round: number;
  max_round: number;
  has_ot: boolean;
  ot_round: number | null;
  judges: IJudgeSeat[];
  open_id: string;
  result: IMatchResult | null;
}

export type WinCorner = (typeof WIN_CORNERS)[number];
export type ResultType = (typeof RESULT_TYPES)[number];

/** Kết quả trận, tên trường như payload update_match_result của MMA. */
export interface IMatchResult {
  win_corner: WinCorner;
  result_type: ResultType | null;
  finish_round: number | null;
  finish_time: string | null;
  win_method_desc: string | null;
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
/**
 * Nghỉ giữa hiệp như MMA: không có accumulated, mỗi lần bắt đầu đếm lại từ durationSeconds. lastStartedAt có thể ở
 * tương lai (nghỉ tự chạy chờ AUTO_BREAK_DELAY_MS sau hết hiệp). Venue thêm: `visible` (popup đang hiện, `stop` giữ
 * nguyên) và `frozenRemaining` (giây còn lại lúc bấm `stop`, để màn hình đứng số; null khi không dừng).
 */
export interface IBreakTimer {
  isRunning: boolean;
  durationSeconds: number;
  lastStartedAt: number | null;
  visible: boolean;
  frozenRemaining: number | null;
}

/** `venue:match:<id>:R:<r>:timer` (STRING JSON): đồng hồ chính, ném ngã, nghỉ giữa hiệp của hiệp r. */
export interface IRoundTimer {
  status: ClockStatus;
  round: number;
  mainTimer: IClock;
  takedown: IClock & { isRunning: boolean };
  breakTimer: IBreakTimer;
}

/** Y tế hai góc: mỗi lần bấm đếm lại từ durationSeconds, không cộng dồn (không có accumulated). */
export interface IMedicalBoth {
  durationSeconds: number;
  lastStartedAt: number | null;
  isRunning: boolean;
}

/** `venue:match:<id>:medical` (STRING JSON): quỹ y tế mỗi góc (cả trận) và khối hai góc. */
export interface IMedical {
  medicalRed: IClock & { isRunning: boolean };
  medicalBlue: IClock & { isRunning: boolean };
  medicalBoth: IMedicalBoth;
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

/**
 * Một ghế trong `score:live[round]`: ghế, tên, và các trường điểm `red_*` / `blue_*` chép từ phiếu lúc duyệt (như
 * on-approve-round-score.js của MMA; venue chép thêm finishes, finish_type).
 */
export interface ILiveJudgeEntry {
  position: number;
  name: string;
  [field: string]: string | number;
}

/**
 * Giá trị field `<round>` của `venue:match:<id>:score:live`. judges: ghế được duyệt (theo judgeId); confirmed: bàn bật
 * hiện lên màn chiếu (confirm_round). Venue thêm `skipped`: ghế chưa nộp lúc duyệt, giữ để gửi lại writer đủ ghế.
 */
export interface IScoreLiveRound {
  round: number;
  isPublic: boolean;
  confirmed: boolean;
  judges: Record<string, ILiveJudgeEntry>;
  skipped: Record<string, ILiveJudgeEntry>;
}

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
  /** Điểm đã duyệt theo hiệp (score:live). */
  live: Record<number, IScoreLiveRound>;
  pending: IPinPending[];
}

// ── Phiếu điểm ──

export type Corner = (typeof CORNERS)[number];
export type CounterField = (typeof COUNTER_FIELDS)[number];
export type FinishType = (typeof FINISH_TYPES)[number];

/**
 * Đích lệnh phiếu của giám định: trận và hiệp màn hình đang hiện. Venue từ chối lệnh nhắm trận khác (STALE_COMMAND):
 * sau `next_match` ghế chép sang trận mới, lệnh trễ của trận cũ không được ghi vào phiếu trận mới.
 */
export interface ISheetTarget {
  matchId: number;
  round: number;
}

/** Một lần bấm của giám định: đúng một trường, giá trị tuyệt đối. */
export interface IScoreUpdate extends ISheetTarget {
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
/** Nghỉ giữa hiệp: `shown` popup đang hiện, `frozen` số giây đứng yên sau `break_stop` (null = không dừng). */
export type BreakView = SubTimer & { shown: boolean; frozen: number | null };
/** Y tế đỏ / xanh: quỹ `base` giây cả trận, đã dùng `used`. */
export type MedicalView = {
  base: number;
  used: number;
  on: boolean;
  t0: number | null;
};
/** Y tế hai góc: mỗi lần bấm đếm lại `base` giây, còn lại = base − (now − t0). */
export type MedicalBothView = {
  base: number;
  on: boolean;
  t0: number | null;
};
type LogLine = [time: string, actor: string, pos: string, message: string];
type ViewSeat = { pos: JudgePos; name: string; online: boolean };
type ViewPending = { pos: JudgePos; name: string; at: string; token: string };
/**
 * Phiếu một ghế trên màn hình; `win`: điểm thắng hiệp đã duyệt (bàn có thể đã sửa tay), chỉ có ở hiệp đã duyệt.
 * `resubmit`: phiếu đang sửa lại sau khi đã nộp; bàn duyệt hiệp lúc này thì bản hiện tại được tính.
 */
export type ViewSheet = {
  red: ICornerStats;
  blue: ICornerStats;
  state: 'scoring' | 'sent' | 'approved' | 'skipped';
  win?: { red: number; blue: number };
  resubmit?: true;
};

/** Một hiệp trên bảng: phiếu theo ghế, `display` = bàn đã bật hiện lên màn chiếu. */
export type ViewRound = { display?: boolean } & Partial<
  Record<JudgePos, ViewSheet>
>;

export interface IMatchView {
  matchId: string;
  /** Số hiệp chính của trận; lát kết thúc trận dùng để biết hiệp cuối. */
  roundCount: number;
  base: number;
  rem: number;
  status: ClockStatus;
  t0: number | null;
  /** Hiệp đang chấm điểm (current_round): giám định chấm, bàn duyệt hiệp này. */
  round: number;
  /** Hiệp của đồng hồ (timer_round): nút đồng hồ nhắm hiệp này; hết giờ thì tự sang hiệp sau trước khi bàn duyệt. */
  timerRound: number;
  otUsed: boolean;
  ot: boolean;
  brk: BreakView;
  td: SubTimer;
  med: { red: MedicalView; blue: MedicalView; both: MedicalBothView };
  judges: ViewSeat[];
  pending: ViewPending[];
  /** Theo hiệp: "1", "2"…; hiệp phụ có khóa "OT". */
  rounds: Record<string, ViewRound>;
  logs: LogLine[];
  /** Trận đã có kết quả (update_match_result): mọi lệnh chấm và đồng hồ bị từ chối. */
  ended: boolean;
  result: IMatchResult | null;
}

/** Tình trạng hàng lệnh chờ lên cloud, bàn trọng tài chính hiện thành badge. */
export interface IOutboxStatus {
  pending: number;
  error: string | null;
  /** Lệnh venue đã tự bỏ vì cloud không nhận (hàng không dừng); bàn bấm "Đã xem" thì xóa. */
  warning: string | null;
}

/** Sự kiện `state` socket phát cho mọi tab: trận đang chấm (null nếu chưa mở), giờ server, tình trạng outbox. */
export interface IStateEvent {
  state: IMatchView | null;
  serverNow: number;
  outbox: IOutboxStatus;
}

// ── Lệnh outbox: body đúng DTO của writer (apps/scoring/src/features/matches/dto) ──

/** Thông tin trận lấy từ gói ngày (MatchSnapshotDto), gửi kèm lệnh open và finish. */
export interface IMatchSnapshot {
  eventId: number;
  bout: number | null;
  category: string;
  round: string;
  red: { name: string; club: string };
  blue: { name: string; club: string };
}

/** POST matches/:id/open (OpenMatchDto). */
export interface IOutboxOpen {
  kind: 'open';
  matchId: number;
  body: { openId: string; match: IMatchSnapshot };
}

/** Điểm một góc trên phiếu (CornerSheetDto). */
export interface ICornerSheet {
  out_of_bound: number;
  minus_point: number;
  plus_2point: number;
  takedown: number;
  striking: number;
  finishes: number;
  warning: number;
  technical: number;
  winning: number;
}

/** Phiếu một ghế của hiệp đã duyệt (JudgeSheetDto). */
export interface IRoundJudgeSheet {
  seat: JudgePos;
  name: string;
  skipped: boolean;
  red: ICornerSheet;
  blue: ICornerSheet;
}

/** PUT matches/:id/rounds/:round (SaveRoundDto); gửi lại cùng hiệp thì writer ghi đè. */
export interface IOutboxRound {
  kind: 'round';
  matchId: number;
  round: number;
  body: { openId: string; judges: IRoundJudgeSheet[] };
}

/** POST matches/:id/finish (FinishMatchDto). */
export interface IOutboxFinish {
  kind: 'finish';
  matchId: number;
  body: {
    openId: string;
    winCorner: WinCorner;
    resultType: ResultType | null;
    finishRound: number | null;
    finishTime: string | null;
    description: string | null;
    match: IMatchSnapshot;
  };
}

/** POST matches/:id/abort (AbortMatchDto): bàn rời sàn khi trận vừa mở chưa duyệt hiệp; competition trả trận về SCHEDULED. */
export interface IOutboxAbort {
  kind: 'abort';
  matchId: number;
  body: { openId: string };
}

export type OutboxItem =
  IOutboxOpen | IOutboxRound | IOutboxFinish | IOutboxAbort;

// ── Lệnh đồng hồ ──

export type TimerEvent =
  | (typeof TIMER_EVENTS)[number]
  | (typeof TAKEDOWN_EVENTS)[number]
  | (typeof BREAK_EVENTS)[number];

// Lệnh theo hiệp: đồng hồ chính, ném ngã (không có `takedown_resume`, popup MMA không có nút tiếp), nghỉ giữa hiệp.
export type TimerCommand =
  | { type: 'timer_start' }
  | { type: 'timer_pause' }
  | { type: 'timer_reset' }
  | { type: 'timer_adjust'; seconds: number }
  | { type: 'timer_set_duration'; seconds: number }
  | { type: (typeof TAKEDOWN_EVENTS)[number] }
  | { type: 'break_start' | 'break_stop' | 'break_close' }
  | { type: 'break_adjust'; seconds: number };

export type MedicalEvent = (typeof MEDICAL_EVENTS)[number];
export type MedicalCorner = (typeof MEDICAL_CORNERS)[number];

// Lệnh theo trận: y tế đỏ, xanh hoặc cả hai (adjust chỉ đỏ, xanh).
export type MedicalCommand =
  | { type: 'medical_start' | 'medical_stop'; corner: MedicalCorner }
  | {
      type: 'medical_adjust';
      corner: Exclude<MedicalCorner, 'both'>;
      seconds: number;
    };

/** Y tế mới + đồng hồ chính đã tạm dừng cùng lệnh (null nếu đồng hồ chính không chạy) + dòng nhật ký. */
export interface IMedicalChange {
  medical: IMedical;
  timer: IRoundTimer | null;
  message: string;
}

/**
 * Đồng hồ mà nút trên màn hình đang nhắm: trận và hiệp FE đang hiển thị. Venue đối chiếu với trận, hiệp hiện hành
 * trước khi ghi, để lệnh bấm cho hiệp 1 không rơi vào hiệp 2 khi đồng hồ vừa chuyển hiệp.
 */
export interface ITimerTarget {
  matchId: number;
  round: number;
}

/**
 * Đồng hồ mới + dòng nhật ký sau một lệnh hoặc khi hết giờ. roundEndedAt (epoch ms) chỉ có khi đồng hồ chính của hiệp
 * vừa hết giờ: mốc để hẹn nghỉ giữa hiệp tự chạy ở hiệp kế.
 */
export interface ITimerChange {
  timer: IRoundTimer;
  message: string;
  roundEndedAt?: number;
}

// ── Mã từ chối, ack của lệnh socket ──

export type TimerRejectCode = 'CLOCK_RUNNING' | 'CLOCK_STOPPED';

export type SheetRejectCode =
  'SHEET_APPROVED' | 'SHEET_SUBMITTED' | 'SHEET_NOT_SUBMITTED';

/** Chung cho mọi lệnh cần trận đang chấm: chưa mở trận, hoặc trận đã có kết quả. */
export type MatchRejectCode = 'NO_MATCH_OPEN' | 'MATCH_ENDED';

export type JudgeRejectCode =
  | SheetRejectCode
  | MatchRejectCode
  | 'PIN_INVALID'
  | 'PENDING_NOT_FOUND'
  | 'JUDGE_NOT_SEATED'
  | 'SEAT_TAKEN'
  | 'ROUND_STALE'
  | 'STALE_COMMAND';

/** Ack lệnh đồng hồ. STALE_COMMAND: nút nhắm trận hoặc hiệp khác với đồng hồ hiện hành. */
export type TimerAck =
  | { ok: true }
  | {
      ok: false;
      code: TimerRejectCode | MatchRejectCode | 'STALE_COMMAND';
    };

/** Ack lệnh ghép ghế / phiếu điểm. */
export type JudgeAck = { ok: true } | { ok: false; code: JudgeRejectCode };

/**
 * Từ chối lệnh hiệp và trận của bàn (duyệt, sửa điểm, màn chiếu, hiệp phụ, đặt lại, kết quả):
 * ROUND_NOT_CURRENT duyệt hiệp không phải hiệp đang chấm; ROUND_APPROVED hiệp đã duyệt; ROUND_NOT_APPROVED sửa điểm
 * hay bật màn chiếu cho hiệp chưa duyệt; SEAT_NOT_APPROVED ghế không có điểm duyệt ở hiệp đó; NO_JUDGES chưa ghế nào;
 * OT_ALREADY_USED đã có hiệp phụ; ROUNDS_NOT_APPROVED tạo hiệp phụ khi hiệp chính cuối chưa duyệt; ROUNDS_APPROVED
 * đặt lại toàn trận khi đã duyệt hiệp nào đó (điểm đã xếp lên cloud); MATCH_NOT_ENDED sang trận kế khi trận hiện tại
 * chưa có kết quả.
 */
export type RoundRejectCode =
  | MatchRejectCode
  | 'STALE_COMMAND'
  | 'ROUND_NOT_CURRENT'
  | 'ROUND_APPROVED'
  | 'ROUND_NOT_APPROVED'
  | 'SEAT_NOT_APPROVED'
  | 'NO_JUDGES'
  | 'OT_ALREADY_USED'
  | 'ROUNDS_NOT_APPROVED'
  | 'ROUNDS_APPROVED'
  | 'MATCH_NOT_ENDED';

/** Phán quyết trận từ điểm đã duyệt (tallyVerdict của MMA): đa số tuyệt đối giám định, không ai đạt → DRAW. */
export interface IVerdict {
  verdict: 'RED' | 'BLUE' | 'DRAW';
  redVotes: number;
  blueVotes: number;
  drawVotes: number;
}

/** Ack lệnh hiệp và trận. OT_CONFIRM_REQUIRED: trận chưa hòa, bàn gửi lại start_ot với force để vẫn tạo hiệp phụ. */
export type RoundAck =
  | { ok: true }
  | { ok: false; code: RoundRejectCode }
  | ({ ok: false; code: 'OT_CONFIRM_REQUIRED' } & IVerdict);

/** Ack next_match: `next` là id trận vừa mở, null khi sàn hết trận kế (sàn giữ trận cũ). */
export type NextMatchAck =
  { ok: true; next: number | null } | { ok: false; code: RoundRejectCode };

/** Kết quả duyệt / từ chối: máy chờ (socketId) cần được báo, cùng ghế và judgeId của nó. */
export interface IPendingDecision {
  socketId: string;
  judgeId: string;
  position: number;
}
