// Cấu hình cố định của scoring-venue (laptop sân) ở một chỗ: muốn đổi tên service, khóa Redis, giới hạn thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo máy (Redis, khóa kênh V, mã bàn) không để ở đây mà ở biến môi trường.

export const SERVICE_NAME = 'scoring-venue';

// FE gọi thẳng laptop (không qua gateway), nên prefix riêng api/venue cho khỏi lẫn với api/scoring của writer.
export const API_GLOBAL_PREFIX = 'api/venue';

// Khóa Redis giữ gói ngày (JSON nguyên văn writer trả), nạp từ file lúc khởi động.
export const DAY_PACKAGE_KEY = 'venue:daypkg';

// Id trận laptop đang chấm (con trỏ); mỗi laptop một trận hiện hành.
export const CURRENT_MATCH_KEY = 'venue:mat:current';

// Snapshot trận đang chấm (đồng hồ, ghế giám định, điểm từng hiệp), cùng hình dạng phần dùng chung của LiveState ở FE.
export const matchStateKey = (matchId: number) =>
  `venue:match:${matchId}:state`;

// Phiên bàn trọng tài chính: token do POST /desk/login phát, sống DESK_TOKEN_TTL_SECONDS giây.
export const deskTokenKey = (token: string) => `venue:desk:${token}`;
export const DESK_TOKEN_TTL_SECONDS = 24 * 60 * 60;

// Hàng lệnh chờ gửi lên writer (LIST, đầu hàng gửi trước) và lỗi 4xx làm dừng hàng.
export const OUTBOX_KEY = 'venue:outbox';
export const OUTBOX_ERROR_KEY = 'venue:outbox:error';

// Header FE gửi token bàn trọng tài chính.
export const DESK_TOKEN_HEADER = 'x-desk-token';

// Mã lần mở trận (openId) do FE sinh: tối đa 64 ký tự, giống OPEN_ID_MAX_LENGTH của writer.
export const OPEN_ID_MAX_LENGTH = 64;

// Số ghế giám định của một sàn (J1–J3).
export const JUDGE_SEAT_COUNT = 3;

// Mặc định đồng hồ phụ và bước chỉnh đồng hồ chính (giây), giống initialLive() của FE.
export const CLOCK_STEP_SECONDS = 10;
export const BREAK_SECONDS = 60;
export const TAKEDOWN_SECONDS = 20;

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
