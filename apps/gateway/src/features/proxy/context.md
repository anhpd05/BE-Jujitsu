# Proxy

Điểm vào duy nhất của API: chuyển `/api/<service>/**` sang identity, competition, commerce, scoring; chặn access token giả ở cửa.
Không có nghiệp vụ, không đọc body, không kiểm quyền (quyền do guard của từng service kiểm).

## Dữ liệu sở hữu

- Không có bảng, không có khóa Redis. Nhớ JWKS của identity trong bộ nhớ (tải lại khi gặp `kid` lạ).

## API

| Method | Path                  | Ai gọi                                                     |
| ------ | --------------------- | ---------------------------------------------------------- |
| \*     | `/api/identity/**`    | FE, CMS → identity (bỏ `/identity` khỏi path, `stripName`) |
| \*     | `/api/competition/**` | FE, CMS → competition                                      |
| \*     | `/api/commerce/**`    | FE, CMS → commerce                                         |
| \*     | `/api/scoring/**`     | sân (kênh V), CMS, app → scoring                           |

WebSocket: chỉ `/api/scoring/socket.io/` (điểm trực tiếp cho khán giả) được chuyển sang scoring; đường khác bị đóng.

## Phụ thuộc

- Service khác: identity (`JWKS_URL`), competition, commerce, scoring (`*_URL` trong `config/env.validation.ts`).
- Lib: `@org/guards/jwks.verifier`, `@org/middlewares/request-logger`, `@org/contracts/error-body`.

## Luật nghiệp vụ chính

- Thứ tự trong `main.ts`: mã request + log → CORS → kiểm JWT → xóa `x-user-*` → proxy. Đều gắn bằng `app.use` vì phải
  chạy trước router Nest.
- WebSocket **không** đi qua các bước trên (Node bắn sự kiện `upgrade` riêng): không log, không kiểm JWT. Vì vậy chỉ mở
  đường công khai, chỉ xem; đường cần đăng nhập phải tự kiểm token trong `ScoreSocketProxy`.
- Có `Authorization` (ở mọi path) mà sai dạng, sai chữ ký, hết hạn → 401 `UNAUTHORIZED`; không tải được JWKS → 503.
- Service không trả lời → 503 `SERVICE_UNAVAILABLE`; chưa trả header sau `PROXY_TIMEOUT_MS` → 504 `GATEWAY_TIMEOUT`.
- Xóa header `x-user-*` của client; bỏ `access-control-*`, `x-request-id`, `x-powered-by` của service (gộp `Vary`);
  thêm `X-Forwarded-For/Proto/Host`.
