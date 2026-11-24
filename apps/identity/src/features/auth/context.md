# Auth

Đăng ký, đăng nhập, làm mới token, đăng xuất cho fan (app) và admin (CMS); xem, sửa hồ sơ của chính mình; chặn dò mật
khẩu. Fan nhận refresh token trong body, admin nhận trong cookie HttpOnly `vijj_admin_rt`.

## Dữ liệu sở hữu

- Khóa Redis: `identity:login-fail:<type>:<email>:<ip>` (String đếm, TTL `LOGIN_FAIL_WINDOW_SECONDS`), `identity:login-lock:<type>:<email>:<ip>` (String, TTL `LOGIN_LOCK_SECONDS`; IPv6 đổi `:` thành `-`), `identity:profile:<type>:<id>` (Hash, TTL `PROFILE_CACHE_TTL_SECONDS`, chuyển đổi ở `profile-cache.ts`)
- Không sở hữu bảng: đọc ghi `users`, `admins` qua `Repository<User>`, `Repository<Admin>` (import `UsersModule`, `AdminsModule`)

## API (prefix `/api`; qua gateway `/api/identity/...`)

| Method     | Path                                                                                          | Ai gọi    |
| ---------- | --------------------------------------------------------------------------------------------- | --------- |
| POST       | `/auth/register`, `/auth/login`, `/auth/refresh` (Public); `/auth/logout` (Fan)               | App fan   |
| GET, PATCH | `/me`                                                                                         | Fan       |
| POST       | `/admin/auth/login`, `/admin/auth/refresh` (Public, cookie); `/admin/auth/logout` (mọi admin) | CMS       |
| GET        | `/admin/me`                                                                                   | Mọi admin |

## Phụ thuộc

- Feature trong app: `users` (`UsersService.createUser` khi đăng ký), `admins`, `session` (quản lý phiên và ký access token)
- Lib: `@org/guards` (`@Public`, `@UserRoute`, `@AdminRoute`), `@org/configuration` (Redis)

## Luật nghiệp vụ chính

- Sai `LOGIN_MAX_FAILURES` lần trong cửa sổ theo (loại tài khoản + email + IP) → khóa tạm, trả 429 + `Retry-After` (Lua ở `login-attempts.script.ts`).
- Sai email, sai mật khẩu, tài khoản `LOCKED` cùng trả `INVALID_CREDENTIALS`; luôn đúng 1 lần bcrypt để không lộ email có hay không.
- Làm mới token đọc Postgres: fan bị khóa hoặc xóa mềm không lấy được token mới. `GET /me`, `PATCH /me` trả 404 cho fan đã xóa mềm hoặc bị khóa (access token còn hạn).
- Lỗi DB/Redis trả 503 `AUTH_UNAVAILABLE`; sửa hồ sơ xong xóa cache, xóa hỏng thì 503. `/admin/me` trả mỗi quyền kèm `code`, `app_service`.
