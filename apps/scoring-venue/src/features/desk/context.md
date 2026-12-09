# Desk

Mã bàn trọng tài chính: nhập `VENUE_DESK_CODE` để nhận token phiên bàn, không dùng tài khoản cloud (mất Internet vẫn
vào được bàn). Khuyến nghị cho giải thật: ghi danh tài khoản lúc còn mạng thay cho mã chung.

## Dữ liệu sở hữu

- `venue:desk-session:<token>` (TTL 24 giờ).

## API

| Method | Path                     | Ai gọi                                                                               |
| ------ | ------------------------ | ------------------------------------------------------------------------------------ |
| POST   | `/api/venue/desk/login`  | FE màn nhập mã bàn                                                                   |
| POST   | `/api/venue/desk/logout` | FE nút "Rời bàn": xóa `venue:desk-session:<token>` (header `x-desk-token`), luôn 204 |

`DeskGuard` (header `x-desk-token`) bảo vệ route chỉ bàn gọi được; sai hoặc hết hạn → 401 `DESK_TOKEN_INVALID`. Sai mã
→ 401 `DESK_CODE_INVALID`.

## Phụ thuộc

- Biến môi trường `VENUE_DESK_CODE`; Redis local (`REDIS_CLIENT`).
