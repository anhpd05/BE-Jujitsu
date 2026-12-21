// Cấu hình cố định của scoring-venue (laptop sân) ở một chỗ: muốn đổi tên service, khóa Redis, giới hạn thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo máy (Redis, khóa kênh V, mã bàn) không để ở đây mà ở biến môi trường.

export const SERVICE_NAME = 'scoring-venue';

// FE gọi thẳng laptop (không qua gateway), nên prefix riêng api/venue cho khỏi lẫn với api/scoring của writer.
export const API_GLOBAL_PREFIX = 'api/venue';

// Khóa Redis đặt theo mẫu của hệ MMA (Docs/core-cham-diem.md mục 4.2), prefix `venue` thay cho `mma`. Không TTL (trừ
// phiên bàn): cuối ngày dọn bằng `node scripts/scoring-venue-local.mjs reset`.

// Lịch của giải venue đang chấm: JSON IEventPackage {event_id, event_name, published_at, days: gói từng ngày}.
// Bàn chọn giải (POST /event) thì ghi đè; laptop có DAY_PACKAGE_FILE thì ghép ngày của file vào lúc khởi động.
export const EVENT_PACKAGE_KEY = 'venue:event-package';

// Id trận sàn đang chấm (giống `slot:<slotId>:match` của MMA; laptop chỉ chạy một sàn nên bỏ slotId).
export const SLOT_MATCH_KEY = 'venue:slot:match';

// STRING JSON IJudgeSeat[]: ghế còn phiên của trận bàn vừa rời sàn (hoặc trận đã xong khi đổi giải), chép sang trận mở
// kế để giám định không phải ghép PIN lại. Mở trận thì xóa khóa này.
export const SEATS_CARRY_KEY = 'venue:seats:carry';

// Mẫu SCAN mọi khóa của một trận (detail, đồng hồ, y tế, nhật ký, phiếu, điểm đã duyệt); không gồm venue:match:ended.
export const matchKeysPattern = (matchId: number) => `venue:match:${matchId}:*`;

// SET id các trận đã ghi kết quả trên laptop (update_match_result). Gói ngày kéo về trước khi đấu nên vẫn ghi
// SCHEDULED; DayPackageStore đọc khóa này để coi chúng là FINISHED (thẻ sàn hiện trận kế, không mở lại được).
export const ENDED_MATCHES_KEY = 'venue:match:ended';

// HASH thông tin trận: status, current_round, timer_round, max_round, has_ot, ot_round, judges, open_id, result (xem matches.utils.ts).
export const matchDetailKey = (matchId: number) =>
  `venue:match:${matchId}:detail`;

// STRING JSON đồng hồ một hiệp (roundState): status, mainTimer, takedown, breakTimer.
export const roundTimerKey = (matchId: number, round: number) =>
  `venue:match:${matchId}:R:${round}:timer`;

// STRING JSON y tế đỏ / xanh / cả hai góc, dùng chung cả trận.
export const matchMedicalKey = (matchId: number) =>
  `venue:match:${matchId}:medical`;

// LIST nhật ký trận, dòng mới nhất ở đầu, giữ AUDIT_LIMIT dòng.
export const matchAuditKey = (matchId: number) =>
  `venue:match:${matchId}:audit`;
export const AUDIT_LIMIT = 40;

// Phiên bàn trọng tài chính: token do POST /desk/login phát, sống DESK_TOKEN_TTL_SECONDS giây.
export const deskSessionKey = (token: string) => `venue:desk-session:${token}`;
export const DESK_TOKEN_TTL_SECONDS = 24 * 60 * 60;

// Ghép ghế giám định theo MMA: PIN một lần (5 phút) → yêu cầu chờ bàn duyệt (5 phút) → phiên ghế (24 giờ).
// HASH venue:pin:<pin> {judgeId}; venue:pin-pending:<token> {judgeId, pincode, position, socketId};
// venue:judge-session:<judgeId> {judgeId, matchId, position}. Token socket của giám định chính là judgeId.
export const pinKey = (pin: string) => `venue:pin:${pin}`;
export const pinPendingKey = (token: string) => `venue:pin-pending:${token}`;
export const PIN_PENDING_PATTERN = 'venue:pin-pending:*';
export const judgeSessionKey = (judgeId: string) =>
  `venue:judge-session:${judgeId}`;
export const PIN_TTL_SECONDS = 5 * 60;
export const PIN_PENDING_TTL_SECONDS = 5 * 60;
export const JUDGE_SESSION_TTL_SECONDS = 24 * 60 * 60;

// HASH phiếu thô một ghế một hiệp (SCORE_DEFAULTS của MMA, thêm red_/blue_finish_type).
export const judgeScoreKey = (
  matchId: number,
  round: number,
  judgeId: string,
) => `venue:match:${matchId}:R:${round}:J:${judgeId}:score`;

// HASH điểm đã duyệt (MATCH_SCORE_LIVE của MMA): field = số hiệp, value = JSON {round, isPublic, confirmed, judges,
// skipped}. Bàn duyệt hiệp nào thì ghi hiệp đó; giám định không sửa được phiếu của hiệp đã có ở đây.
export const matchScoreLiveKey = (matchId: number) =>
  `venue:match:${matchId}:score:live`;

// Hàng lệnh chờ gửi lên writer (LIST, đầu hàng gửi trước) và lỗi 4xx làm dừng hàng.
export const OUTBOX_KEY = 'venue:outbox';
export const OUTBOX_ERROR_KEY = 'venue:outbox:error';
// Cảnh báo cho bàn khi venue tự bỏ một lệnh cloud không nhận mà không cần dừng hàng (lệnh rời trận bị STALE_OPEN_ID).
export const OUTBOX_WARNING_KEY = 'venue:outbox:warning';

// Vòng gửi outbox: mỗi lệnh chờ writer tối đa 10 giây; mất mạng hoặc writer lỗi 5xx thì gửi lại sau 1, 2, 4, 8 rồi
// 15 giây (giữ ở 15 giây tới khi gửi được).
export const OUTBOX_REQUEST_TIMEOUT_MS = 10_000;
export const OUTBOX_RETRY_BASE_MS = 1000;
export const OUTBOX_RETRY_MAX_MS = 15_000;
// Nhịp tự kiểm hàng outbox khi không có thay đổi nào báo vòng gửi (ms).
export const OUTBOX_IDLE_CHECK_MS = 15_000;

// Bàn bấm "Tải lịch": cả lần kéo (lịch công khai + gói từng ngày) phải xong trong 8 giây, ngắn hơn hạn 10 giây FE chờ
// venue, để bàn nhận đúng lỗi thay vì FE tự bỏ cuộc trong khi venue vẫn lưu lịch về sau.
export const EVENT_PULL_DEADLINE_MS = 8_000;

// Header gửi khóa kênh V lên writer (VENUE_KEY_HEADER của apps/scoring).
export const VENUE_KEY_HEADER = 'x-venue-key';

// Header FE gửi token bàn trọng tài chính.
export const DESK_TOKEN_HEADER = 'x-desk-token';

// Mã lần mở trận (openId) do FE sinh: tối đa 64 ký tự, giống OPEN_ID_MAX_LENGTH của writer.
export const OPEN_ID_MAX_LENGTH = 64;

// Số ghế giám định của một sàn (J1–J3).
export const JUDGE_SEAT_COUNT = 3;

// Thời lượng mặc định (giây) của đồng hồ phụ: nghỉ giữa hiệp, ném ngã, quỹ y tế mỗi góc; giống initialLive() của FE.
export const BREAK_SECONDS = 60;
export const TAKEDOWN_SECONDS = 20;
export const MEDICAL_SECONDS = 180;

// Giới hạn lệnh đồng hồ: một lần chỉnh tối đa 10 phút, thời lượng hiệp 1 giây đến 1 giờ.
export const TIMER_ADJUST_MAX_SECONDS = 600;
export const ROUND_SECONDS_MAX = 3600;

// Đồng hồ phụ (ném ngã, nghỉ giữa hiệp, y tế): một lần chỉnh tối đa 10 phút; nghỉ giữa hiệp tự chạy sau khi hết hiệp
// chính chưa cuối một khoảng chờ này (ms), giống nhịp chuông của MMA.
export const SUB_CLOCK_ADJUST_MAX_SECONDS = 600;
export const AUTO_BREAK_DELAY_MS = 5_000;

// Redis lỗi đúng lúc chốt hết giờ: thử lại sau khoảng này (ms) cho tới khi ghi được.
export const EXPIRY_RETRY_MS = 1000;

// Nhịp mỗi trận (phút) để vẽ khung giờ sàn và giờ dự kiến từng trận; giống MATCH_MINUTES của
// scripts/competition-demo-schedule.mjs vì gói ngày không mang số phút mỗi trận của sàn.
export const MATCH_MINUTES = 15;

// Khóa kênh V (header x-venue-key gửi writer): độ dài tối thiểu, giống VENUE_KEY_MIN_LENGTH của writer.
export const VENUE_KEY_MIN_LENGTH = 32;

// Mã bàn trọng tài chính nhập để vào màn điều khiển: độ dài tối thiểu.
export const DESK_CODE_MIN_LENGTH = 6;

// Giới hạn tham số đường dẫn và query.
export const PG_INT_MAX = 2_147_483_647; // id trận là SERIAL của competition
export const MAX_COMPETITION_DAY = 366; // ngày thi đấu thứ mấy của giải, giống writer

// Lệnh đồng hồ của bàn, tên sự kiện socket giống MMA.
export const TIMER_EVENTS = [
  'timer_start',
  'timer_pause',
  'timer_reset',
  'timer_adjust',
  'timer_set_duration',
] as const;

// Lệnh đồng hồ phụ của bàn, tên sự kiện socket giống MMA. Ném ngã và nghỉ giữa hiệp theo hiệp (payload {matchId,
// round}); y tế theo trận (payload {matchId, corner}).
export const TAKEDOWN_EVENTS = [
  'takedown_start',
  'takedown_stop',
  'takedown_reset',
] as const;
export const BREAK_EVENTS = [
  'break_start',
  'break_stop',
  'break_close',
  'break_adjust',
] as const;
export const MEDICAL_EVENTS = [
  'medical_start',
  'medical_stop',
  'medical_adjust',
] as const;
export const MEDICAL_CORNERS = ['red', 'blue', 'both'] as const;

// Phiếu điểm theo MMA (mma-be config/constants/redis.js): hai góc, các trường đếm giám định ghi trực tiếp
// (MUTABLE_SCORE_FIELDS; finishes 0 | 1 và finish_type xử lý riêng), loại kết thúc sớm venue thêm.
export const CORNERS = ['red', 'blue'] as const;
export const COUNTER_FIELDS = [
  'out_of_bound',
  'minus_point',
  'warning',
  'plus_2point',
  'takedown',
  'striking',
] as const;
export const FINISH_TYPES = ['KO', 'TKO', 'SUB'] as const;

// Cảnh cáo tối đa mỗi góc mỗi hiệp; ra biên ≥ 3 thì thua, trừ điểm ≥ 2 thì truất quyền (điểm thắng về 0).
export const WARNING_MAX = 3;
// Số đếm tối đa của các trường khác trên phiếu: writer nhận mỗi trường và điểm kỹ thuật (2 × plus_2point + takedown +
// striking) trong 0–999, chặn ở 99 thì điểm kỹ thuật không vượt 396 và lệnh `round` không bị writer từ chối.
export const COUNTER_MAX = 99;
export const SCORE_RULES = { OUT_OF_BOUND_LOSE: 3, MINUS_POINT_DQ: 2 };

// Hiệp phụ (OT): đúng một hiệp sau max_round, thời lượng cố định như OT_ROUND_DURATION_SECONDS của MMA.
export const OT_ROUND_SECONDS = 60;

// Kết quả trận (update_match_result), giới hạn giống FinishMatchDto của writer.
export const WIN_CORNERS = ['RED', 'BLUE'] as const;
export const RESULT_TYPES = [
  'KO',
  'TKO',
  'SUBMISSION',
  'DECISION',
  'WALKOVER',
] as const;
export const MAX_ROUND = 20;
export const RESULT_DESCRIPTION_MAX_LENGTH = 1000;
// Điểm thắng hiệp bàn sửa tay (score_edit): số nguyên 0–999 như CornerSheetDto.winning của writer.
export const WINNING_SCORE_MAX = 999;
