# Day package

Giữ gói ngày (lịch đã công bố của một ngày thi đấu) trên laptop sân và trả cho FE màn chọn sàn, thông tin trận, trận kế.
Mỗi lần venue khởi động, gói được nạp vào Redis theo một trong hai nguồn:

- Laptop sân (`DAY_PACKAGE_FILE`): file kéo từ writer lúc còn Internet
  (`node scripts/scoring-venue-local.mjs pull <eventId> <day>`); không gọi mạng.
- Venue trên VPS (`EVENT_DAY`): gọi writer `GET {WRITER_URL}/day-package?eventId=&day=` kèm `x-venue-key`.

## Dữ liệu sở hữu

- Khóa Redis: `venue:day-package` (không TTL): JSON gói ngày (`IDayPackage` của `@org/messaging`). Đọc thêm
  `venue:slot:match` (do feature `matches` ghi) để biết trận laptop đang chấm, và SET `venue:match:ended` (trận đã ghi
  kết quả trên laptop): `DayPackageStore.get()` trả các trận đó với status `FINISHED` vì gói kéo trước khi đấu.
- File `DAY_PACKAGE_FILE` (mặc định `apps/scoring-venue/data/day-package-<eventId>-<day>.json`, git ignore).

## API

| Method | Path                          | Ai gọi                                      |
| ------ | ----------------------------- | ------------------------------------------- |
| GET    | `/api/venue/context`          | FE màn chọn sàn (giải, ngày của gói)        |
| GET    | `/api/venue/mats?eventId&day` | FE màn chọn sàn                             |
| GET    | `/api/venue/mats/current`     | FE bàn TTC, display (trận laptop đang chấm) |
| GET    | `/api/venue/matches/:id`      | FE bàn TTC, màn chấm                        |
| GET    | `/api/venue/matches/:id/next` | FE bàn TTC                                  |

## Phụ thuộc

- Lib: `@org/configuration/redis.module` (`REDIS_CLIENT`), `@org/messaging/scoring-competition.contract` (kiểu gói ngày).
- Biến môi trường: `EVENT_ID`, và một trong `DAY_PACKAGE_FILE` (ngày lấy theo gói trong file) hoặc `EVENT_DAY` (kèm
  `WRITER_URL`, `VENUE_API_KEY`). Đặt cả hai hoặc không đặt cái nào thì app không khởi động.

## Luật nghiệp vụ chính

- Khởi động bằng file: có file thì ghi đè `venue:day-package`; không có file thì cảnh báo và giữ gói cũ trong Redis
  (nếu có); file không phải JSON hoặc thiếu `event_id`, `day`, `slots` thì app dừng.
- Khởi động bằng `EVENT_DAY`: writer trả 200 với gói đúng `EVENT_ID`, `EVENT_DAY` thì ghi đè `venue:day-package`; HTTP
  khác 200, gói khác giải/ngày, thiếu `event_id`, `day`, `slots`, hoặc quá 15 giây thì app dừng (Docker chạy lại).
- `GET /mats`: gói đang giữ khác `eventId`/`day` được hỏi hoặc chưa có gói → `[]`. Khung giờ và giờ dự kiến tính theo
  `MATCH_MINUTES` (15 phút mỗi trận) vì gói ngày không mang số phút của sàn.
- Thẻ sàn: trận laptop đang chấm (`venue:slot:match`, chưa ghi kết quả) hiện trước và `live: true`, không tính vào
  `waiting`; không có (hoặc trận đó đã có kết quả) thì trận `FIGHTING` đầu tiên (đấu dở trên cloud), rồi `SCHEDULED`
  đầu tiên. `/matches/:id/next`: trận `SCHEDULED` đủ hai góc đầu tiên đứng sau trận đó trong cùng sàn (đúng trận
  `next_match` sẽ mở), hết hàng → `null`.
- Trận không có trong gói → 404 `MATCH_NOT_IN_DAY_PACKAGE`. Route trả `null` gửi JSON `null` (không để body rỗng).
