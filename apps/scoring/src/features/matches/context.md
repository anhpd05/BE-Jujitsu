# Matches

Vai writer của scoring: cổng API cho laptop sân (kênh V) và cho CMS tra phiếu. Lưu phiếu điểm đã duyệt từng hiệp và kết
quả trận ở Mongo, chuyển lệnh mở trận, hủy mở trận, lấy gói ngày sang competition (S1), phát tin "trận đã xong" (E1).
Laptop sân không bao giờ gọi thẳng competition.

## Dữ liệu sở hữu

- Mongo `scoring_db`, collection `match_scores` (`schemas/match-score.schema.ts`): mỗi trận một document, `_id` là
  `matchId` của competition. Trường: `openId` (mã lần mở hiện hành, `null` sau khi hủy), `eventId`, `bout`, `match`
  (tên VĐV, hạng mục, vòng để tra phiếu), `rounds` (object theo số hiệp, mỗi hiệp là mảng phiếu giám định), `result`
  (kết quả trận, `null` = chưa chốt). Index `{ eventId, bout }`.
- Không có Postgres, không dùng Redis (đợt 3). Kết quả chính thức nằm ở `competition_db`, do competition ghi khi nhận E1.

## API

| Method | Path                                              | Ai gọi         | Quyền / xác thực                |
| ------ | ------------------------------------------------- | -------------- | ------------------------------- |
| GET    | `/api/scoring/venue/day-package?eventId&day`      | laptop sân (V) | header `x-venue-key`            |
| POST   | `/api/scoring/venue/matches/:id/open`             | laptop sân (V) | header `x-venue-key`            |
| POST   | `/api/scoring/venue/matches/:id/abort`            | laptop sân (V) | header `x-venue-key`            |
| PUT    | `/api/scoring/venue/matches/:id/rounds/:round`    | laptop sân (V) | header `x-venue-key`            |
| POST   | `/api/scoring/venue/matches/:id/finish`           | laptop sân (V) | header `x-venue-key`            |
| GET    | `/api/scoring/admin/events/:eventId/scores?bout=` | CMS            | JWT + quyền `MATCH_SCORES_VIEW` |
| GET    | `/api/scoring/public/matches/:id/score`           | app khán giả   | công khai                       |
| WS     | `/api/scoring/socket.io` (lệnh `watch`)           | app khán giả   | công khai                       |

- `VenueMatchesController` (`@Public()` + `VenueApiKeyGuard`): kênh V. Sai hoặc thiếu khóa → 401 `VENUE_KEY_INVALID`.
- `AdminMatchScoresController` (`@AdminRoute('MATCH_SCORES_VIEW')`): tra phiếu theo hiệp, trả `ScoreLookup`.
- `PublicMatchScoresController`, `ScoresGateway` (`@Public()`): điểm trực tiếp, chỉ xem. Cả hai hỏi
  `MatchVisibilityService` trước khi đọc điểm.
- Mô tả từng route, body, mã lỗi: [Docs/api-scoring.md](../../../../../Docs/api-scoring.md).

## Phụ thuộc

- Service khác: competition. S1 qua TCP (`match.start`, `match.abort`, `day-package.get`, `match.public-check`, chờ tối đa
  3 giây; lệnh cuối có circuit breaker riêng để khán giả không làm nghẽn lệnh của sân), E1 qua RabbitMQ (`match.finished`, chờ RabbitMQ xác nhận tối đa 5 giây). Cả hai nằm trong `competition.client.ts`.
- Lib: `@org/messaging/scoring-competition.contract` (tên lệnh, queue, khuôn dữ liệu), `@org/messaging/rabbitmq-tcp.transport`
  (`quorumQueueOptions`: client RabbitMQ khai queue đúng tham số của competition), `@org/guards/auth.guard` (`@Public`,
  `@AdminRoute`), `@org/contracts/permissions` (mã quyền).
- Biến môi trường: `MONGO_URL`, `RABBITMQ_URL`, `COMPETITION_TCP_HOST`, `COMPETITION_TCP_PORT`, `VENUE_API_KEY`.
  Hằng số (timeout, giới hạn DTO, tên header) ở `common/constants.ts`.

## Luật nghiệp vụ chính

- **Thứ tự ghi:** `open` và `abort` gọi S1 trước, Mongo sau. `finish` ghi Mongo trước, gửi E1 sau; `rounds` chỉ ghi
  Mongo. Mongo lỗi → 5xx và sân gửi lại: mọi lệnh đều gửi lại an toàn.
- **`openId`** là mã một lần mở trận do laptop sân sinh. Lệnh mang mã khác mã hiện hành là lệnh cũ → 409 `STALE_OPEN_ID`.
  `open` bằng mã mới xóa phiếu của lần mở cũ. `rounds` chưa có hồ sơ → 404 `MATCH_NOT_OPENED`.
- **`open` ghi Mongo chỉ khi** S1 trả trận `FIGHTING` đúng `openId`; trận `FINISHED` hoặc hồ sơ đã có kết quả →
  409 `MATCH_ALREADY_FINISHED`, không xóa gì. S1 `match.start` với trận đã xong **không báo lỗi**, nên writer phải tự kiểm.
- **`abort`** chỉ xóa phiếu và mã khi hồ sơ đúng `openId` và chưa có kết quả; S1 báo trận `FINISHED` → 409
  `MATCH_ALREADY_FINISHED`; S1 báo trận vẫn `FIGHTING` với mã khác (venue khác giữ trận) → 409 `STALE_OPEN_ID`; cả hai
  không xóa gì. Trận đã về `SCHEDULED` (đã hủy rồi, hoặc lần mở chưa lên cloud) → 200: gửi lại lệnh hủy vô hại.
- **Kết quả đầu tiên của một lần mở là cố định:** `finish` gửi lại y hệt (đủ 5 trường) → 200 và gửi E1 lại (competition bỏ
  qua tin trùng); gửi khác → 409 `RESULT_ALREADY_RECORDED`, không gửi E1. `finish` cho trận chưa có hồ sơ vẫn nhận (tạo
  hồ sơ từ `match`).
- **200 của `finish`** nghĩa là RabbitMQ đã nhận tin. Chưa nhận trong 5 giây → 503 `BROKER_UNAVAILABLE`. Writer không có
  job gửi lại: sân gửi lại.
- **Upsert Mongo:** `open` lọc `{ _id, result: null }` và so `openId` bằng pipeline `$cond` (lọc thêm `openId` kèm `upsert`
  khi trận đã có mã khác sẽ lỗi E11000); mọi giá trị từ sân bọc `$literal`. `finish` dùng chính E11000 để biết hồ sơ đã có
  kết quả hoặc mã khác. Update Mongoose không kiểm `required` nên `rounds` và `finish` bật `runValidators`.
- **Lỗi S1 → HTTP** (`toHttpError`): lỗi nghiệp vụ giữ nguyên mã và status (dưới 500); lệch hợp đồng → 502
  `COMPETITION_CONTRACT_MISMATCH`; quá 3 giây → 504 `COMPETITION_TIMEOUT`; còn lại 503 `COMPETITION_UNAVAILABLE`.
- **Không log nguyên lỗi RabbitMQ:** lỗi nối có URL kèm mật khẩu. Chỉ log mô tả đã làm sạch (`describeBrokerError`).
- **Tra phiếu** (`lookupScores`, `toScoreLookup`): `bout` là chuỗi query (bắt buộc, tối đa 20 ký tự, thiếu hoặc dài hơn
  thì 400); chỉ chuỗi toàn chữ số và không quá `PG_INT_MAX` mới được tra, sai dạng trả `notfound` (200) để FE hiện câu báo
  thay vì 400. Lấy hồ sơ `updatedAt` mới nhất của `(eventId, bout)` (`bout` có thể trùng khi competition đánh số lại
  lịch). Không có hồ sơ hoặc hồ sơ không có `match` → `notfound`; chưa có phiếu nào `skipped: false` → `nopoints` (kèm
  `match`); còn lại `ok` với `rounds` sắp tăng dần theo số hiệp và `source` là `archive` khi `result` khác `null`,
  ngược lại `live`.
- **Điểm trực tiếp:** `open`, `abort`, `rounds`, `finish` ghi Mongo xong thì báo `onChange`; `ScoresGateway` hỏi quyền xem
  rồi đẩy trọn bảng điểm cho phòng `match:<id>`. Mỗi trận một vòng đẩy tuần tự; lỗi thì tự thử lại khi còn người xem.
  Đẩy không bao giờ làm chậm hay hỏng lệnh của sân. `finish` báo trước khi gửi E1.
- **Điều kiện laptop sân phải giữ** (writer không khóa theo trận): một trận một laptop, lệnh của một trận gửi tuần tự, không
  gửi lại `open` của mã đã bị thay.
