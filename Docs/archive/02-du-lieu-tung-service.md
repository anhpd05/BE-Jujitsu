# 02 — Dữ liệu từng service

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Tài liệu này chốt **ranh giới sở hữu dữ liệu**. Danh sách bảng và trường dưới đây là
khung cấp kiến trúc; entity TypeORM (PostgreSQL) và schema Mongoose (MongoDB) đầy đủ được viết ở giai đoạn chi tiết nhưng không được
đổi chủ sở hữu của bất kỳ thực thể nào mà không cập nhật tài liệu này.

## Bảng sở hữu dữ liệu

| Service | Kho lưu trữ (riêng) | Sở hữu |
|---|---|---|
| `identity` | Postgres `identity_db` | Tài khoản, vai trò, quyền, refresh token |
| `competition` | Postgres `competition_db` + Mongo `competition_content_db` (+ `redis-competition` dự phòng) | Postgres: VĐV, CLB, HLV, hồ sơ trọng tài, giải, ngày thi đấu, thảm, hạng mục, đăng ký, cân, sơ đồ, lịch nháp (`schedule_drafts`) và lịch chính thức, phân công, kết quả chính thức, xung đột kết quả, outbox của `E2`. Mongo: `articles`, `published_schedules`. Redis: chưa có key nào |
| `scoring` | `redis-scoring` + Mongo `scoring_db`; ở sân: `redis-venue` trên laptop sân | `redis-scoring`: dữ liệu đang thi đấu, bỏ trùng thao tác, pub/sub phát điểm, bản ghi điều phối mở trận. Mongo: hồ sơ điểm đầy đủ của từng trận (checkpoint từng hiệp). `redis-venue`: điểm đang chấm, hàng nợ, hàng chờ trận của từng thảm |
| `commerce` | Postgres `commerce_db` + `redis-commerce` | Postgres (**thẩm quyền**): loại vé, đơn vé, giữ chỗ (`expires_at`), vé QR, sản phẩm, tồn kho, đơn shop, thanh toán, hoàn tiền, trạng thái ngày thi đấu, `processed_messages`. Redis: chỉ chặn sớm giữ chỗ (Lua, TTL 10 phút) |
| `gateway` | Không có | Không lưu gì; giới hạn tần suất giữ trong bộ nhớ |

Cấu hình kho dữ liệu: một container PostgreSQL với 3 database (`identity_db`, `competition_db`, `commerce_db`) và 3 user; một container MongoDB với 2 database (`scoring_db`, `competition_content_db`) và 2 user, mỗi user chỉ có quyền `readWrite` trên database của mình (script init tạo thêm `commerce_content_db` + `commerce_content_user` dự phòng, `commerce` chưa dùng). **`redis-competition` chỉ là kho dự phòng** (thêm 15/11/2026): lịch vẫn nằm ở PostgreSQL, Redis không giữ bản có thẩm quyền của dữ liệu nào; không service nào được mượn Redis của service khác.

## Quy ước tham chiếu chéo

Khi một service cần dữ liệu của service khác, nó **chỉ lưu ID kèm bản sao vài trường cần hiển thị**
(gọi là snapshot), không JOIN và không truy vấn sang database khác.

| Tham chiếu | Ở service | Trỏ tới | Bản sao lưu kèm | Cập nhật bản sao khi |
|---|---|---|---|---|
| `match_scores._id` (= `matchId`) | `scoring` | Trận trong `competition` | Hai VĐV, CLB, hạng mục, thời lượng, ghế | Mở trận (`S1a match.start`) |
| Gói ngày ở `redis-venue` | `scoring` (laptop sân) | Trận, VĐV, trọng tài của ngày trong `competition` | Danh sách trận, VĐV, trọng tài của ngày, tài khoản Trọng tài được phân công (email, mã băm mật khẩu, thảm) và danh sách mã băm PIN giám định, có chữ ký | Laptop tải gói mỗi sáng ngày thi đấu |
| `ticket_types.matchday_id` | `commerce` | Ngày thi đấu trong `competition` | Tên giải, ngày thi đấu | Tạo loại vé (`S2`), đổi lịch (`E2`) |
| Bảng trạng thái ngày thi đấu | `commerce` | Ngày thi đấu trong `competition` | Trạng thái ngày và số phiên bản theo ngày | Tạo loại vé (`S2`), áp dụng `E2` |
| `ticket_orders.user_id`, `shop_orders.user_id` | `commerce` | Tài khoản trong `identity` | Không cần (lấy `sub` từ JWT) | — |
| `articles` (Mongo) → `event_id`, `athlete_id`, `match_id` | `competition` | Thực thể trong `competition_db` | Chỉ lưu ID (khác database nên không có khóa ngoại thật) | CMS sửa bài viết |

## `identity` — Postgres `identity_db`

| Bảng | Trường chính | Ghi chú |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `full_name`, `status` (`ACTIVE` / `LOCKED`) | Chỉ người có đăng nhập; đăng nhập bằng email, không dùng số điện thoại. VĐV, CLB, HLV **không** có tài khoản. Email không trùng: tạo trùng trả 409 `EMAIL_EXISTS` (BR11) |
| `roles` | `id`, `code`, `name` | `SUPER_ADMIN`, `ADMIN` (BTC), `STAFF` (cân đo, soát vé), `FAN`. Không có vai trò trọng tài: tài khoản cổng Trọng tài nằm ở `competition` (`referees`), giám định vào bằng PIN |
| `user_roles` | `user_id`, `role_id` | Một user có thể nhiều vai trò |
| `permissions` | `id` (chuỗi, ví dụ `ATHLETE_DELETE`), `module`, `method`, `path`, `name` | Nạp từ danh mục quyền chung `libs/constants` (`permissions/catalog.ts`) |
| `role_permissions` | `role_id`, `permission_id` | Màn phân quyền của CMS sửa bảng này |
| `refresh_tokens` | `id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`, `replaced_by` | Xoay vòng refresh token; chỉ lưu hash. Token đã dùng mà bị dùng lại thì thu hồi cả chuỗi (BR11) |

## `competition` — Postgres `competition_db`

| Nhóm | Bảng | Trường chính |
|---|---|---|
| Danh mục | `clubs` | `id`, `name`, `region`, `logo_url` |
| | `coaches` | `id`, `club_id`, `full_name` |
| | `athletes` | `id`, `club_id`, `full_name`, `gender`, `birth_date`, `belt`, `bio` (tiểu sử), `avatar_url` |
| | `referees` | `id`, `full_name`, `level`, `unit`; tài khoản cổng Trọng tài (BTC tạo trên CMS, không bắt buộc): `email` (không trùng), `password_hash` (bcrypt), `account_status` |
| Giải đấu | `events` | `id`, `name`, `venue`, `start_date`, `end_date`, `status` |
| | `matchdays` | `id`, `event_id`, `date`, `status` (`SCHEDULED` / `CANCELLED` / `RESCHEDULED`), `schedule_version`, `schedule_published_at` |
| | `mats` | `id`, `event_id`, `name` |
| | `categories` | `id`, `event_id`, `gender`, `weight_min`, `weight_max`, `age_min`, `age_max`, `belt`, `status` (`OPEN` / `LOCKED`), `bracket_version` |
| Đăng ký | `registrations` | `id`, `category_id`, `athlete_id`, `status` (`PENDING` / `CONFIRMED` / `WITHDRAWN` / `DISQUALIFIED`), `athlete_snapshot` |
| | `weigh_ins` | `id`, `registration_id`, `weight_kg`, `result` (`PASS` / `FAIL`), `committed_at`, `committed_by` |
| Thi đấu | `matches` | `id`, `category_id`, `round`, `bracket_position`, `red_registration_id`, `blue_registration_id`, `next_match_id`, `next_slot` (`RED` / `BLUE`), `matchday_id`, `mat_id`, `order_no`, `status` (`SCHEDULED` / `FIGHTING` / `FINISHED` / `CANCELLED`), `winner_side`, `method`, `finish_time`, `result_version` |
| | `referee_assignments` | `id`, `match_id`, `referee_id`, `role` (`HEAD_REFEREE`: trọng tài chính trên thảm, chỉ ghi nhận / `REFEREE`: Trọng tài cầm cổng Trọng tài / `JUDGE`), `seat`, `approved_at` |
| | `result_conflicts` | `id`, `match_id`, `incoming_version`, `reason`, `payload`, `resolved_at`, `resolved_by` |
| Lịch | `schedule_drafts` | Mỗi ngày thi đấu một dòng: `matchday_id`, nội dung bản nháp (JSONB: thảm → danh sách trận theo thứ tự), `version` |
| Event | Bảng outbox của `E2` | Mã message (`messageId`), nội dung `matchday.changed`, số phiên bản theo ngày, trạng thái đã gửi. Ghi cùng transaction với thay đổi `matchdays` |
| Nội dung | `videos`, `banners` | Có thể gắn `event_id`, `athlete_id`, `match_id` (khóa ngoại thật vì cùng database) |

`result_conflicts` nhận xung đột từ đồng bộ `S1` và `E1` (ví dụ BTC vừa hủy trận mà sân đã mở tạm) để admin xử lý, không làm hỏng dữ liệu chính thức.

Huy chương và bảng xếp hạng **không lưu thành bảng**: tính khi đọc từ `matches`, giống cách MMA
làm (`tttc-medal-standings-service.js`).

### Lịch thi đấu: bản nháp, chốt lịch, sinh lại nhánh

- **Bản nháp:** `schedule_drafts` giữ JSONB và `version`. Kéo thả chỉ ghi đè JSON này. Hai người cùng sửa: ai lưu sau với `version` cũ thì bị từ chối (khóa lạc quan). Xóa hoặc sinh lại bản nháp bị chặn khi ngày đó đã có trận đang đấu (`FIGHTING`) hoặc đã xong (`FINISHED`).
- **Chốt lịch:** **một transaction** chép nháp vào `matches.mat_id` và `matches.order_no`, tăng `schedule_version`, ghi `schedule_published_at`. Sau transaction mới chụp bản lịch sang Mongo `published_schedules`.
- **Sinh lại nhánh:** `categories.bracket_version`. Thu hồi nhánh là một transaction xóa trận của hạng mục rồi sinh lại, **chỉ khi mọi trận của hạng mục còn `SCHEDULED`**. Đã có trận đấu thì chỉ được hoán đổi VĐV giữa các ô vòng 1 chưa đấu, xử thua (walkover) hoặc truất quyền.
- **Hàng chờ sống trong ngày** không nằm ở `competition` mà ở `redis-venue` trên laptop sân (xem mục `scoring`); đảo thứ tự tại sân chỉ áp dụng cho các trận trong gói ngày.
- **Không có `schedule_backups`** (khác MMA): lịch gốc của ViJJ nằm ở PostgreSQL và đã được sao lưu hằng ngày.

### Mongo `competition_content_db`

| Collection | Một document | Ghi khi |
|---|---|---|
| `articles` | Một bài viết, có thể gắn `event_id`, `athlete_id`, `match_id` (chỉ lưu ID) | CMS tạo hoặc sửa bài |
| `published_schedules` | Bản chụp lịch chính thức đã công bố của một ngày thi đấu | Sau transaction chốt lịch ở PostgreSQL |

User Mongo của `competition` chỉ có quyền `readWrite` trên `competition_content_db`; không đọc được `scoring_db`.

## `scoring` — Redis và Mongo

`scoring` là một codebase với ba vai trò: `writer` (nhận thao tác qua kênh V, bỏ trùng theo số thứ tự, ghi Mongo, chốt trận, phát `E1`, gọi `S1`), `live` (Socket.IO, phát điểm, không ghi dữ liệu) và `venue` (chạy trên laptop sân cùng `redis-venue`).

### Redis (`redis-scoring`, AOF `appendfsync always`)

Mọi thao tác trong lúc thi đấu ghi vào đây để đạt tốc độ realtime. AOF bật `appendfsync always` (tải ghi chỉ khoảng 16 thao tác/s nên chấp nhận được). Tất cả key có tiền tố `scoring:`.

| Key | Kiểu | Nội dung | Thời hạn |
|---|---|---|---|
| `scoring:pin:{pin}` | hash | Ngày thi đấu, thảm, ghế giám định được mời, Trọng tài đã tạo | 5 phút, dùng một lần |
| `scoring:pin-pending:{token}` | hash | Giám định đã nhập PIN, chờ Trọng tài duyệt | 5 phút |
| `scoring:judge-session:{sessionId}` | hash | Thảm, ghế, trạng thái online, socket hiện tại | 1 ngày |
| `scoring:mat:{matId}:current` | string | Trận đang đấu trên thảm | 1 ngày |
| `scoring:mat:{matId}:seats` | set | Các ghế giám định đang ngồi ở thảm (giữ qua nhiều trận) | 1 ngày |
| `scoring:match:{id}:open` | hash | **Bản ghi điều phối mở trận** `{matchId, openId, state}`; `state` gồm trạng thái **chờ hủy** (`PENDING`) khi `S1b` hết hạn mà chưa rõ kết quả. Ghi trước khi gọi `S1a`, chỉ gọi khi Redis xác nhận đã lưu | Không hết hạn khi còn chờ hủy; còn lại 1 ngày |
| `scoring:match:{id}:state` | hash | `LIVE` / `ENDED`, hiệp hiện tại, bản sao hai VĐV, trọng tài chính (ghi nhận), Trọng tài | 1 ngày |
| `scoring:match:{id}:card:{period}:{seat}` | hash | Bộ đếm từng loại đòn theo góc đỏ/xanh, cảnh cáo, đã gửi, đã duyệt | 1 ngày |
| `scoring:match:{id}:seq` | hash | Số thứ tự thao tác đã nhận theo ghế và hiệp, để bỏ trùng và để đối chiếu trước khi duyệt hiệp | 1 ngày |
| `scoring:match:{id}:timer` | string (JSON) | `status`, `durationMs`, `startedAt`, `elapsedMs` | 1 ngày |
| `scoring:match:{id}:audit` | list | Nhật ký thao tác (ai, lúc nào, làm gì) | 1 ngày |
| `scoring:match:{id}:events` | set | `clientEventId` đã xử lý, để chống trùng khi tablet gửi lại (BR4) | 1 ngày |

Tên khóa `...:open`, `...:seq` và thời hạn 1 ngày của hai khóa này là đề xuất cấp kiến trúc, chưa chốt trong báo cáo; tên cuối cùng chốt ở giai đoạn chi tiết, nhưng phải giữ tiền tố `scoring:match:*`. Bản ghi đang chờ hủy không được hết hạn; thời điểm dọn dữ liệu phải giữ được khả năng hoàn tác và đối chiếu hiệp.

Quy tắc dữ liệu:

- **Bỏ trùng theo số thứ tự theo ghế và hiệp:** thao tác có số không lớn hơn số đã nhận thì bỏ qua nên gửi lại không cộng hai lần. Writer ack theo số thứ tự để laptop xóa hàng nợ từng phần.
- **Đối chiếu trước khi duyệt hiệp:** writer đối chiếu số thao tác đã nhận của từng ghế (`scoring:match:*`); thiếu số thì chưa duyệt và yêu cầu laptop gửi lại phần thiếu.
- **Bản ghi điều phối mở trận** `{matchId, openId, state}` giữ bền (AOF) để sau khi writer khởi động lại vẫn biết lần mở nào đang chờ hủy; job thử lại `S1b` đọc từ đây.

Đồng hồ tính theo `startedAt + elapsedMs`, không đếm trong bộ nhớ process, nên khởi động lại
service không làm lệch giờ.

### Mongo `scoring_db`

Hồ sơ điểm bền vững của từng trận. **Không ghi Mongo ở mỗi lần bấm điểm.**

| Collection | Một document | Ghi khi |
|---|---|---|
| `match_scores` | `_id` = `matchId`; `eventId`, `matchdayId`, `matId`, `categoryId`; `fighters` (bản sao); `seats`; `status` (`LIVE` / `FINISHED` / `ABORTED`); `periods[]` (số hiệp, loại `REGULAR` / `EXTRA`, phiếu từng ghế, tổng đã duyệt, **checkpoint của hiệp**: tổng điểm đã duyệt và số thứ tự cuối của mỗi ghế); `result` (`winnerSide`, `method`, `finishTime`); `resultVersion`; `resultPublished`; `corrections[]`; `audit[]`; `openedAt`, `finishedAt` | Tạo khi mở trận; thêm một phần tử `periods` (kèm checkpoint) mỗi khi Trọng tài duyệt hiệp, ghi với `w:majority`; chốt `result` và chép `audit` khi kết thúc trận |

Index bắt buộc: `{ status: 1, resultPublished: 1 }` cho job gửi lại event `E1`.

Quy tắc xóa:

- Chỉ xóa key Redis của trận ở `redis-scoring` **sau khi** document Mongo đã chốt.
- Laptop sân chỉ xóa dữ liệu của một hiệp **sau khi** checkpoint của hiệp đó được ghi vào Mongo với `w:majority`. `w:majority` chỉ bảo đảm dữ liệu đã đến Mongo được lưu bền; bước đối chiếu số thứ tự mới là bảo đảm không mất điểm.
- `resultPublished` chỉ đặt `true` khi `resultVersion` bằng version vừa được broker xác nhận cho `E1` (xem [04](04-saga-va-hoan-tac.md)).

### `redis-venue` — trên laptop sân

Redis của laptop sân (vai trò `venue`), có cấu hình AOF riêng. Không phải kho của backend: backend không đọc trực tiếp.

| Nội dung | Mô tả |
|---|---|
| Điểm đang chấm | Trạng thái và điểm của trận đang đấu ở từng thảm, ghi từ tablet qua LAN |
| Hàng nợ | Thao tác chấm và lời gọi `S1` (`match.start` mở tạm, báo sau) chưa gửi; xóa đến số thứ tự writer đã ack. Worker gửi lại mỗi 8 giây, có cờ chống chạy chồng; `S1` nợ đi trước, rồi thao tác theo thứ tự |
| Hàng chờ trận sống | Thứ tự các trận của từng thảm trong ngày; đảo thứ tự được cả khi mất mạng nhưng chỉ trong các trận của gói ngày |
| Phiên cổng Trọng tài | Phiên của Trọng tài đã đăng nhập ở laptop (gắn `refereeId`, thảm); hết hạn cuối ngày thi đấu |

Ngoài Redis, laptop giữ:

- **Gói ngày** (tải mỗi sáng, có chữ ký): danh sách trận, VĐV, trọng tài của ngày, tài khoản Trọng tài được phân công (chỉ mã băm mật khẩu) và danh sách mã băm PIN. Trọng tài đăng nhập cổng Trọng tài bằng tài khoản trong gói này, có hay mất Internet đều như nhau. Mất mạng thì laptop kiểm PIN giám định theo danh sách này và tự đánh dấu PIN đã dùng; hạn 5 phút tính theo đồng hồ laptop.
- **File JSON dự phòng trên ổ đĩa** để khởi động lại được khi vừa mất mạng vừa mất Redis.

Laptop không gọi `S1` thẳng vào `competition`: lời gọi đang nợ đi qua kênh V (laptop → nginx → API Gateway → writer), writer mới gọi `S1`.

## `commerce` — Postgres và Redis

Giữ chỗ có **thẩm quyền ở `commerce_db`** (có `expires_at`). Redis chỉ chặn sớm để giảm tải PostgreSQL.

| Bảng | Trường chính |
|---|---|
| `ticket_types` | `id`, `matchday_id`, `event_name_snapshot`, `matchday_date_snapshot`, `name`, `price`, `quota`, `sold`, `status` |
| `ticket_orders` | `id`, `user_id`, `ticket_type_id`, `quantity`, `amount`, `status` (`PENDING_PAYMENT` / `PAID` / `CANCELLED` / `PAID_LATE` / `REFUND_PENDING` / `REFUND_MANUAL` / `REFUNDED` / `REFUND_FAILED`), `expires_at` |
| Bảng giữ chỗ | Đơn, loại vé, số lượng, `expires_at`. Tạo cùng transaction với đơn `PENDING_PAYMENT`; hết `expires_at` thì không còn tính vào quota. Thanh toán đơn còn giữ chỗ hiệu lực thì chuyển chính giữ chỗ đó thành đã bán (không cộng hai lần) |
| `tickets` | `id`, `order_id`, `qr_code`, `status` (`VALID` / `USED` / `VOID`), `checked_in_at`, `checked_in_by` |
| `products` | `id`, `sku`, `name`, `price`, `stock`, `status` |
| `shop_orders`, `shop_order_items` | Đơn hàng và dòng hàng, trạng thái tương tự đơn vé |
| `payments` | `id`, `order_type` (`TICKET` / `SHOP`), `order_id`, `provider` (`SEPAY`), mã giao dịch SePay `transaction.id` (**unique**, khóa chống xử lý trùng IPN), `amount`, `status`, `raw_payload` |
| `refunds` | `id`, `payment_id`, `amount`, `status`, `attempts`, `last_error`; với hoàn thủ công thêm người duyệt, chứng từ và mã chuyển khoản (chống xử lý hai lần) |
| Bảng trạng thái ngày thi đấu | `matchday_id`, trạng thái (`SCHEDULED` / `CANCELLED` / `RESCHEDULED`), số phiên bản theo ngày đã áp dụng. Kiểm trong mọi transaction thanh toán; cập nhật khi tạo loại vé (`S2`) hoặc áp dụng `E2` |
| `processed_messages` | `message_id` (unique), `processed_at` — chống xử lý trùng event `E2`; ghi cùng transaction với việc chuyển đơn sang `REFUND_PENDING` |

Ý nghĩa trạng thái đơn (chi tiết ở [04](04-saga-va-hoan-tac.md)):

| Trạng thái | Ý nghĩa |
|---|---|
| `PENDING_PAYMENT` | Đã giữ chỗ, chờ khách trả (10 phút) |
| `PAID` | Đã trả, đã cấp vé |
| `CANCELLED` | Quá hạn chưa trả, chỗ đã nhả. **Chưa phải trạng thái kết thúc**: vẫn nhận IPN muộn và được đối soát |
| `PAID_LATE` | Tiền đến sau khi đơn đã `CANCELLED`; cấp vé chỉ khi còn quota và ngày chưa hủy, ngược lại `REFUND_PENDING` |
| `REFUND_PENDING` | Cần hoàn tiền (ngày bị hủy, hoặc đã trả nhưng hết quota) |
| `REFUND_MANUAL` | Chuyển khoản hoặc thẻ quá hạn void: BTC chuyển trả qua ngân hàng, có người duyệt và chứng từ |
| `REFUNDED` | Đã hoàn xong (void thành công, hoặc BTC xác nhận đã chuyển trả trên Web quản trị) |
| `REFUND_FAILED` | Void thất bại 3 lần đã xác nhận; admin chuyển sang hoàn thủ công |

Redis (`redis-commerce`), tiền tố `commerce:`, **chỉ là lớp chặn sớm** (Lua) để giảm tải PostgreSQL; quota và giữ chỗ vẫn do PostgreSQL quyết định. Chống bán vượt là việc của câu `UPDATE` có điều kiện trên số đã bán và giữ chỗ, không phải của Redis.

| Key | Nội dung | Thời hạn |
|---|---|---|
| `commerce:hold:order:{orderId}` | Số lượng đang giữ của đơn | 10 phút |
| `commerce:hold:ticket-type:{id}` | Tổng số chỗ đang giữ của loại vé (tăng/giảm bằng Lua để chặn sớm) | Không hết hạn, giảm khi nhả |

## Dữ liệu nào **không** được làm

- `scoring` ghi vào `matches` của `competition`. Kết quả chỉ đi qua event `E1`; mở và hủy trận chỉ qua `S1a`, `S1b`.
- `commerce` đọc bảng `matchdays` của `competition`. Chỉ qua `S2` hoặc event `E2`; commerce giữ trạng thái ngày trong bảng riêng của mình.
- Bất kỳ service nào đọc bảng `users` của `identity`. Thông tin người dùng lấy từ JWT.
- Một service dùng Redis hoặc database của service khác (nên không có `redis-competition`).
- Gateway lưu hoặc cache dữ liệu nghiệp vụ.
- Laptop sân gọi `S1` thẳng vào `competition` hoặc ghi thẳng vào Mongo; mọi thứ đi qua kênh V tới writer.
