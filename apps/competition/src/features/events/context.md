# Events

Giải đấu do BTC tạo và quản lý; fan xem giải đang hiện ở trang công khai.

## Dữ liệu sở hữu

- Bảng: `events` (xóa mềm). Unique `name` giữa giải chưa xóa. `status` enum `UPCOMING`/`LIVE`/`ENDED`.

## API (prefix `/api/competition`)

| Method | Path                                                          | Ai gọi                           |
| ------ | ------------------------------------------------------------- | -------------------------------- |
| GET    | `/public/events`, `/public/events/:id`                        | Công khai (chỉ giải `is_public`) |
| GET    | `/admin/events` (phân trang; `search`, `status`, `is_public`) | `EVENTS_LIST`                    |
| GET    | `/admin/events/:id`                                           | `EVENTS_DETAIL`                  |
| POST   | `/admin/events`                                               | `EVENTS_CREATE`                  |
| PATCH  | `/admin/events/:id` (gồm `status`, `is_public`)               | `EVENTS_UPDATE`                  |
| DELETE | `/admin/events/:id` (204)                                     | `EVENTS_DELETE`                  |

## Phụ thuộc

- Được dùng bởi `categories` (`EventsModule` export `TypeOrmModule`; quan hệ `Event.categories`). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- `status` do BTC tự đổi (kết thúc giải = PATCH `status: ENDED`), không tự tính theo ngày (giống mma-be).
- Mốc đóng đăng ký phải sau mốc mở (kiểm theo giá trị sau khi sửa) → 400 `REGISTRATION_WINDOW_INVALID`; null = không giới hạn.
- Tên trùng → 409 `EVENT_NAME_EXISTS`; xóa khi còn hạng mục chưa xóa → 409 `EVENT_HAS_CATEGORIES`.
- Giải ẩn (`is_public = false`): `/public/...` trả 404 (không lộ có giải), admin vẫn thấy. `category_count` đếm bằng một câu SQL cho cả trang.
- `schedule_published_at`: lúc công bố lịch gần nhất (feature `schedules` ghi), có ở cả response công khai. Poster chỉ lưu URL, chưa có upload.
