# Event referees

Trọng tài của từng giải: chụp lại hồ sơ gốc (`referees`) lúc thêm vào giải để sửa hồ sơ sau này không đổi giải đang diễn ra.

## Dữ liệu sở hữu

- Bảng: `event_referees` (xóa mềm). Unique (`event_id`, `referee_id`) giữa dòng chưa xóa. Bản chụp: tên, hạng, quốc tịch, năm sinh, đơn vị (`club_id`, `club_name`, `club_short_name`), `captured_at`; thêm `is_neutral`, `note`.

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                                          | Quyền                        |
| ------ | --------------------------------------------- | ---------------------------- |
| GET    | `/admin/events/:eventId/referees`             | `EVENT_REFEREES_LIST`        |
| GET    | `/admin/events/:eventId/referee-candidates`   | `EVENT_REFEREES_CANDIDATES`  |
| POST   | `/admin/events/:eventId/referees`             | `EVENT_REFEREES_ADD`         |
| PATCH  | `/admin/event-referees/:id`                   | `EVENT_REFEREES_UPDATE`      |
| POST   | `/admin/event-referees/:id/accept-unit` (200) | `EVENT_REFEREES_ACCEPT_UNIT` |
| DELETE | `/admin/event-referees/:id` (204)             | `EVENT_REFEREES_REMOVE`      |

## Phụ thuộc

- `EventsModule` (Repository<Event>), `ClubsModule` (Repository<Club>), `RefereesModule` (Repository<Referee>).

## Luật nghiệp vụ chính

- Thêm vào giải theo từng hồ sơ (`picks`), hồ sơ lỗi không chặn hồ sơ khác; response `{ added, failed }`, mỗi dòng `failed` có `error`: `REFEREE_NOT_FOUND`, `REFEREE_NO_CLUB` (hồ sơ chưa có đơn vị), `REFEREE_ALREADY_IN_EVENT`, `REFEREE_BUSY_ELSEWHERE` (đang ở giải khác chưa `ENDED`: một trọng tài không làm hai giải cùng lúc).
- `drift` ≠ null khi hồ sơ gốc đã đổi đơn vị khác bản chụp; `accept-unit` lấy đơn vị hiện tại vào bản chụp (hồ sơ chưa có đơn vị → 409 `REFEREE_NO_CLUB`).
- Gỡ trọng tài là xóa mềm. Khi BE có phân công trận (ghế, vai cố định), gỡ trọng tài còn ghế phải trả 409 trước khi xóa; hiện chưa có module phân công nên chưa chặn.
