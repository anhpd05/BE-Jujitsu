// Cấu hình cố định của identity ở một chỗ: muốn đổi thời hạn, giới hạn, tên cookie, tên khóa Redis thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo môi trường (DB, Redis, khóa) không để ở đây mà ở biến môi trường.
import type { CookieOptions } from 'express';
import type { AccountType } from '@org/guards/auth.model';

// Mật khẩu
export const BCRYPT_COST = 12; // 2^12 vòng băm, khoảng 0,25 giây mỗi lần
export const BCRYPT_MAX_BYTES = 72; // bcrypt chỉ dùng 72 byte đầu

// Token và phiên đăng nhập
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // tính từ lúc đăng nhập, xoay token không kéo dài
export const MAX_SESSIONS_PER_ACCOUNT = 5; // đăng nhập máy thứ 6 thì phiên cũ nhất bị đẩy ra (Q2)
// Token cũ vừa bị đổi vẫn nhận lại token mới trong khoảng này (2 tab gọi làm mới cùng lúc không bị đăng xuất) (R6)
export const REFRESH_GRACE_MS = 15 * 1000;

// Chặn dò mật khẩu (Q3): sai LOGIN_MAX_FAILURES lần trong cửa sổ → khóa LOGIN_LOCK_SECONDS
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;
export const LOGIN_LOCK_SECONDS = 10 * 60;

// Cache hồ sơ /me
export const PROFILE_CACHE_TTL_SECONDS = 60 * 60;

// Ảnh đại diện của fan: app xin chữ ký rồi tải thẳng lên Cloudinary. Cloudinary từ chối file ngoài các đuôi này (tham số
// được ký); dung lượng tối đa chỉ để app báo sớm.
export const AVATAR_FOLDER = 'vimma/users/avatar';
export const AVATAR_ALLOWED_FORMATS = 'jpg,jpeg,png,webp';
export const AVATAR_MAX_BYTES = 4 * 1024 * 1024;
export const AVATAR_URL_MAX_LENGTH = 500; // khớp cột users.avatar_url

// Danh sách fan cho admin (GET /admin/users)
export const ADMIN_USERS_DEFAULT_PAGE_SIZE = 20;
export const ADMIN_USERS_MAX_PAGE_SIZE = 100;
export const ADMIN_USERS_MAX_PAGE = 10_000;

// Healthcheck: DB treo thì /health trả 503 sau thời gian này, không treo theo
export const DB_PING_TIMEOUT_MS = 1500;

// Postgres
export const POSTGRES_UNIQUE_VIOLATION = '23505'; // mã lỗi Postgres khi trùng unique index
export const PG_INT_MAX = 2_147_483_647; // id SERIAL của roles, permissions, rewards là integer: số lớn hơn làm Postgres lỗi 500

// Cookie chứa refresh token của admin CMS (Q4).
// path là đường dẫn trình duyệt thấy qua gateway (/api/identity/...), không phải đường dẫn trong identity.
export const ADMIN_REFRESH_COOKIE = 'vijj_admin_rt';
export const ADMIN_REFRESH_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true, // JavaScript trên trang không đọc được
  secure: true, // chỉ gửi qua HTTPS
  sameSite: 'strict', // trang web khác không gửi kèm được (chống CSRF)
  path: '/api/identity/admin/auth',
};

// Tên khóa Redis. Mọi khóa đều có TTL vì redis-identity dùng volatile-ttl.
export const SESSION_KEY_PREFIX = 'identity:session:';

// Ghép đuôi khóa đăng nhập sai: loại tài khoản, email, IP (vd. user:a@x.com:203.0.113.5).
// IPv6 có ":" trùng dấu tách cấp của tên khóa nên đổi thành "-" (::1 → --1). Sau khi đổi, IP không còn ":", nên dấu ":"
// cuối cùng luôn tách email với IP: hai cặp email + IP khác nhau không ra cùng một khóa.
function buildLoginKeyTail(type: AccountType, email: string, ip: string) {
  return `${type}:${email}:${ip.replaceAll(':', '-')}`;
}

// Mỗi hàm bên dưới nhận id và trả tên khóa Redis tương ứng (chỉ ghép chuỗi, không gọi Redis).
export const REDIS_KEYS = {
  session: (sid: string) => SESSION_KEY_PREFIX + sid, // key lưu thông tin một phiên đăng nhập (chủ phiên, đời và nonce của refresh token)
  accountSessions: (type: AccountType, accountId: string) =>
    `identity:account-sessions:${type}:${accountId}`, // key lưu danh sách sessionId của một tài khoản (để đẩy ra khi đăng nhập quá số phiên)
  loginFail: (type: AccountType, email: string, ip: string) =>
    `identity:login-fail:${buildLoginKeyTail(type, email, ip)}`, // key lưu số lần đăng nhập thất bại trong cửa sổ LOGIN_FAIL_WINDOW_SECONDS
  loginLock: (type: AccountType, email: string, ip: string) =>
    `identity:login-lock:${buildLoginKeyTail(type, email, ip)}`, // key đánh dấu đang bị khóa đăng nhập (tự hết sau LOGIN_LOCK_SECONDS)
  profile: (type: AccountType, id: string) => `identity:profile:${type}:${id}`, // key Hash lưu hồ sơ /me của một tài khoản (có cache)
  missionProgress: (userId: string) => `identity:mission-progress:${userId}`, // key đếm số lần báo tiến độ nhiệm vụ trong cửa sổ (chặn spam)
};

// Nhiệm vụ & Xu
export const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000; // mốc ngày/tuần của nhiệm vụ theo giờ VN (không đổi giờ mùa hè)
export const STREAK_REWARDS = [10, 10, 20, 20, 30, 30, 100] as const; // Xu ngày 1..7 của chuỗi đăng nhập
export const MISSION_PROGRESS_LIMIT = 30; // số lần báo tiến độ tối đa mỗi fan trong MISSION_PROGRESS_WINDOW_SECONDS
export const MISSION_PROGRESS_WINDOW_SECONDS = 60;
export const WALLET_RECENT_LIMIT = 20; // số giao dịch Xu gần nhất trả kèm số dư
export const MISSION_MAX_REWARD = 100_000;
export const MISSION_MAX_TARGET = 1000;

// Đổi Xu lấy quà
export const REDEMPTION_CODE_PREFIX = 'GQ-';
export const REDEMPTION_CODE_RANDOM_LENGTH = 8;
export const REDEMPTION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bỏ I, O, 0, 1 để đọc mã không nhầm
export const ADMIN_REDEMPTIONS_DEFAULT_PAGE_SIZE = 20;
export const ADMIN_REDEMPTIONS_MAX_PAGE_SIZE = 100;
export const ADMIN_REDEMPTIONS_MAX_PAGE = 10_000; // page quá lớn làm OFFSET vượt bigint của Postgres → lỗi 500
