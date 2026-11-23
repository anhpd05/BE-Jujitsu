# Session

Vòng đời một phiên đăng nhập: tạo phiên trong Redis, ký access token (JWT RS256), xoay refresh token, kết thúc phiên,
công bố khóa công khai (JWKS) để service khác tự kiểm access token.

## Dữ liệu sở hữu

- Khóa Redis: `identity:session:<sid>` (chủ phiên, đời, nonce của refresh token), `identity:account-sessions:<type>:<id>` (danh sách phiên của tài khoản); TTL theo `REFRESH_TTL_MS`
- Không lưu refresh token: token đúng khi chữ ký HMAC đúng và đời, nonce khớp Redis (`refresh-token.ts`)

## API

| Method | Path                     | Ai gọi                         |
| ------ | ------------------------ | ------------------------------ |
| GET    | `/.well-known/jwks.json` | Public (service khác tải khóa) |

## Phụ thuộc

- Feature trong app: không. `auth` gọi `SessionService`, `TokenService`; `app.module.ts` đưa `TokenService` làm `AccessTokenVerifier` cho guard toàn app
- Biến môi trường: `REFRESH_TOKEN_HMAC_KEY`, `JWT_PRIVATE_KEY_PATH`, `JWT_PUBLIC_KEY_PATH`
- Lib: `@org/guards` (`AccessTokenVerifier`, claim JWT), `@org/configuration` (Redis)

## Luật nghiệp vụ chính

- Access token sống `ACCESS_TOKEN_TTL_SECONDS`; phiên sống `REFRESH_TTL_MS` tính từ lúc đăng nhập, xoay token không kéo dài.
- Tối đa `MAX_SESSIONS_PER_ACCOUNT` phiên mỗi tài khoản; vượt thì phiên cũ nhất bị đẩy ra.
- Token cũ dùng lại trong `REFRESH_GRACE_MS` nhận lại token đời hiện tại (GRACE); ngoài ân hạn là REUSE, xóa phiên.
- Mọi thao tác phiên chạy bằng Lua (`session.scripts.ts`) để không bị race giữa các request song song.
