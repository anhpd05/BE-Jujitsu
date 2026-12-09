# Day package

Giữ gói ngày (lịch đã công bố của một ngày thi đấu) trên laptop sân và trả cho FE màn chọn sàn, thông tin trận, trận kế.
Gói được kéo từ writer một lần lúc còn Internet (`node scripts/scoring-venue-local.mjs pull <eventId> <day>`), lưu
file, rồi nạp vào Redis local mỗi lần venue khởi động. Không gọi mạng.

## Dữ liệu sở hữu

- Khóa Redis: `venue:daypkg` (không TTL): JSON gói ngày (`IDayPackage` của `@org/messaging`).
- File `DAY_PACKAGE_FILE` (mặc định `apps/scoring-venue/data/day-package-<eventId>-<day>.json`, git ignore).

## API

| Method | Path                          | Ai gọi               |
| ------ | ----------------------------- | -------------------- |
| GET    | `/api/venue/mats?eventId&day` | FE màn chọn sàn      |
| GET    | `/api/venue/mats/current`     | FE bàn TTC           |
| GET    | `/api/venue/matches/:id`      | FE bàn TTC, màn chấm |
| GET    | `/api/venue/matches/:id/next` | FE bàn TTC           |

## Phụ thuộc

- Lib: `@org/configuration/redis.module` (`REDIS_CLIENT`), `@org/messaging/scoring-competition.contract` (kiểu gói ngày).
- Biến môi trường: `DAY_PACKAGE_FILE`, `EVENT_ID` (ngày lấy theo gói trong file; gói khác giải thì app dừng).

## Luật nghiệp vụ chính

- Khởi động: có file thì ghi đè `venue:daypkg`; không có file thì cảnh báo và giữ gói cũ trong Redis (nếu có); file
  không phải JSON hoặc thiếu `event_id`, `day`, `slots` thì app dừng.
- `GET /mats`: gói đang giữ khác `eventId`/`day` được hỏi hoặc chưa có gói → `[]`. Khung giờ và giờ dự kiến tính theo
  `MATCH_MINUTES` (15 phút mỗi trận) vì gói ngày không mang số phút của sàn.
- `next` của thẻ sàn: trận `FIGHTING` đầu tiên, không có thì `SCHEDULED` đầu tiên. `/matches/:id/next`: trận
  `SCHEDULED` đầu tiên đứng sau trận đó trong cùng sàn, hết hàng → `null`.
- Trận không có trong gói → 404 `MATCH_NOT_IN_DAY_PACKAGE`. Route trả `null` gửi JSON `null` (không để body rỗng).
