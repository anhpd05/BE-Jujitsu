# Day package

Giữ lịch một giải (mọi ngày đã công bố) ở `venue:event-package` và trả cho FE màn chọn sàn, thông tin trận, trận kế.
Lịch vào Redis theo một trong hai nguồn:

- Laptop sân (`DAY_PACKAGE_FILE` kèm `EVENT_ID`): file kéo từ writer lúc còn Internet
  (`node scripts/scoring-venue-local.mjs pull <eventId> <day>`); lúc khởi động venue ghép ngày của file vào lịch, không
  gọi mạng.
- Bàn chọn giải (`POST /api/venue/event`, nút "Tải lịch", cả laptop có Internet lẫn VPS): `DayPackageStore.pullEvent`
  đọc lịch công khai (`COMPETITION_PUBLIC_URL`) để biết ngày nào có trận, rồi gọi writer
  `GET {WRITER_URL}/day-package?eventId=&day=` kèm `x-venue-key` cho từng ngày; `MatchesService.switchEvent` ghi lịch
  bằng `addSave`.

## Dữ liệu sở hữu

- Khóa Redis: `venue:event-package` (không TTL): JSON `IEventPackage` (`event-package.types.ts`): giải, `publishedAt`
  và các ngày, mỗi ngày là một gói `IDayPackage` của `@org/messaging`. Đọc thêm `venue:slot:match` (do feature `matches`
  ghi) để biết trận laptop đang chấm, và SET `venue:match:ended` (trận đã ghi kết quả trên laptop): `DayPackageStore`
  trả các trận đó với status `FINISHED` vì gói kéo trước khi đấu.
- File `DAY_PACKAGE_FILE` (mặc định `apps/scoring-venue/data/day-package-<eventId>-<day>.json`, git ignore).

## API

| Method | Path                          | Ai gọi                                                                    |
| ------ | ----------------------------- | ------------------------------------------------------------------------- |
| GET    | `/api/venue/context`          | FE màn chọn sàn: `{eventId, eventName, publishedAt, days: [{day, date}]}` |
| GET    | `/api/venue/mats?eventId&day` | FE màn chọn sàn                                                           |
| GET    | `/api/venue/mats/current`     | FE bàn TTC, display (trận laptop đang chấm)                               |
| GET    | `/api/venue/matches/:id`      | FE bàn TTC, màn chấm                                                      |
| GET    | `/api/venue/matches/:id/next` | FE bàn TTC                                                                |

## Phụ thuộc

- Lib: `@org/configuration/redis.module` (`REDIS_CLIENT`), `@org/messaging/scoring-competition.contract` (kiểu gói ngày).
- Biến môi trường: `WRITER_URL`, `VENUE_API_KEY`, `COMPETITION_PUBLIC_URL` (mặc định lịch công khai của
  `api.anhpddev.com`; compose VPS đặt địa chỉ nội bộ). `DAY_PACKAGE_FILE` kèm `EVENT_ID` là tùy chọn: để trống thì bàn
  chọn giải; đặt cái này mà thiếu cái kia thì app không khởi động.

## Luật nghiệp vụ chính

- Chọn giải (`pullEvent`): danh sách ngày lấy từ `COMPETITION_PUBLIC_URL` (giải ẩn hoặc không có → 404
  `EVENT_NOT_FOUND`; chưa công bố ngày nào → 409 `EVENT_HAS_NO_PUBLISHED_DAY`), gói từng ngày kéo từ writer cùng lúc,
  cả lần kéo dùng một hạn chung 8 giây (`EVENT_PULL_DEADLINE_MS`); ngày writer báo chưa công bố bỏ qua; lỗi khác (mất
  mạng, quá hạn, 401, 5xx, gói sai) → 503 `SCHEDULE_UNREACHABLE`.
- Nạp file lúc khởi động: cùng giải thì ghép ngày của file vào lịch đang giữ (ngày bàn đã tải được giữ), đang chấm dở
  một trận không có trong lịch sau khi ghép thì cảnh báo và giữ nguyên Redis; file là giải khác thì ghi lịch mới và bỏ
  con trỏ sàn, ghế chờ trong cùng MULTI; không có file mà Redis giữ giải khác thì bỏ lịch đó (kèm con trỏ sàn, ghế chờ),
  trừ khi đang chấm dở trận của giải đó. File không phải JSON hoặc thiếu `event_id`, `day`, `slots` thì app dừng (chi
  tiết lệch so với plan: `plans/261212-1823-venue-vps-ca-giai-roi-san/lech-so-voi-plan.md`).
- `GET /mats`: lịch đang giữ khác `eventId` được hỏi, không có `day` đó, hoặc chưa có lịch → `[]`. Khung giờ và giờ dự
  kiến tính theo `MATCH_MINUTES` (15 phút mỗi trận) vì gói ngày không mang số phút của sàn. Tra ngày bằng
  `day(eventId, day)`.
- Thẻ sàn: trận laptop đang chấm (`venue:slot:match`, chưa ghi kết quả) hiện trước và `live: true`, không tính vào
  `waiting`; không có (hoặc trận đó đã có kết quả) thì trận `FIGHTING` đầu tiên (đấu dở trên cloud), rồi `SCHEDULED`
  đầu tiên. `/matches/:id/next`: trận `SCHEDULED` đủ hai góc đầu tiên đứng sau trận đó trong cùng sàn (đúng trận
  `next_match` sẽ mở), hết hàng → `null`.
- Trận không có trong lịch → 404 `MATCH_NOT_IN_DAY_PACKAGE`. Route trả `null` gửi JSON `null` (không để body rỗng).
