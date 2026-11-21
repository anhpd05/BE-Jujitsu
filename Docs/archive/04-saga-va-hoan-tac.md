# 04 — Saga và hoàn tác

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Yêu cầu của thầy: **luồng nhiều bước phải thiết kế sẵn Saga hoặc hoàn tác**. Bảng dưới liệt kê
**mọi** luồng đi qua hơn một service hoặc qua hệ thống ngoài. Tên bảng và trạng thái dữ liệu xem [02](02-du-lieu-tung-service.md).

## Tổng hợp

| # | Luồng | Các bước | Điều phối | Hoàn tác khi lỗi |
|---|---|---|---|---|
| 1 | Mua vé | Chặn sớm bằng Lua → một transaction PostgreSQL (quota + giữ chỗ + đơn `PENDING_PAYMENT`) → thanh toán SePay (form do commerce ký) → IPN cấp vé (`PAID` hoặc `PAID_LATE`) | `commerce` (orchestration) | Quá hạn: nhả chỗ, `CANCELLED` (chưa kết thúc, vẫn nhận IPN muộn). Job đối soát mỗi 15 phút quét cả đơn `CANCELLED`. Đã trả mà không cấp được vé: `REFUND_PENDING` |
| 2 | Đặt hàng shop | Giữ hàng → thanh toán SePay → xác nhận | `commerce` (orchestration), dùng chung module thanh toán với luồng 1 | Trả lại tồn kho, hủy đơn |
| 3 | Hủy hoặc đổi lịch ngày thi đấu | `competition` ghi trạng thái + dòng outbox trong một transaction → relay phát `E2` → `commerce` chuyển đơn sang `REFUND_PENDING` → worker hoàn tiền | Theo event (choreography), có outbox | Message trùng hoặc cũ: bỏ qua. Lỗi hạ tầng: thử lại 3 lần rồi DLQ. Hoàn tiền lỗi: `REFUND_FAILED` rồi `REFUND_MANUAL`, admin xử lý |
| 4 | Mở trận | Laptop sinh `openId` → writer lưu bản ghi điều phối `{matchId, openId, state}` → `S1a match.start` kèm `openId` → `competition` chuyển `FIGHTING` → writer tạo hồ sơ điểm | `scoring` writer | `S1b match.abort` kèm `openId` đưa trận về `SCHEDULED`; chưa rõ kết quả thì giữ trạng thái chờ hủy và job thử lại. Mất mạng, quá 3 s hoặc nhận lỗi rõ ràng: laptop **mở tạm, báo sau** (nợ `S1`); `competition` từ chối thì ghi `result_conflicts` |
| 5 | Chốt kết quả trận | `scoring` ghi Mongo → `E1` → `competition` ghi kết quả + sơ đồ | Theo event, có outbox | Gửi trùng: bỏ qua theo version. Bị từ chối: `result_conflicts`, admin xử lý |

## Saga 1 — Mua vé

Thanh toán dùng **SePay Cổng thanh toán** (sandbox khi bảo vệ). Hai điểm cần nhớ:

- Commerce **tự ký form checkout** (HMAC, `SEPAY_MERCHANT_SECRET`), nên bước "tạo link thanh toán" không còn là lời gọi mạng có thể timeout.
- Trang `success_url` chỉ để hiển thị. **Chỉ IPN hoặc đối soát qua API SePay mới đổi trạng thái tiền.**

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT: một transaction PostgreSQL gồm quota, giữ chỗ và đơn
  PENDING_PAYMENT --> PAID: IPN ORDER_PAID đủ điều kiện
  PENDING_PAYMENT --> REFUND_PENDING: đã trả nhưng hết quota hoặc ngày bị hủy
  PENDING_PAYMENT --> CANCELLED: quá 10 phút chưa trả
  CANCELLED --> PAID_LATE: IPN đến muộn hoặc đối soát xác nhận đã trả
  CANCELLED --> [*]: SePay xác nhận đơn đã hủy và đối soát không có giao dịch
  PAID_LATE --> PAID: còn quota và ngày chưa hủy
  PAID_LATE --> REFUND_PENDING: hết quota hoặc ngày đã hủy
  PAID --> REFUND_PENDING: ngày thi đấu bị hủy (E2)
  REFUND_PENDING --> REFUNDED: void thẻ thành công
  REFUND_PENDING --> REFUND_MANUAL: chuyển khoản hoặc thẻ quá hạn void
  REFUND_PENDING --> REFUND_FAILED: void thất bại 3 lần đã xác nhận
  REFUND_FAILED --> REFUND_MANUAL: admin chuyển sang hoàn thủ công
  REFUND_MANUAL --> REFUNDED: BTC xác nhận đã chuyển trả
  REFUNDED --> [*]
```

**Đặt chỗ và tạo đơn** (App người hâm mộ → nginx `limit_req` → API Gateway → commerce; lúc mở bán `limit_req` chỉ cho tối đa 400 req/s vào commerce, phần dư trả 429 và client thử lại có jitter). API tạo đơn là `POST /api/commerce/orders` (trong commerce: `POST /orders`), **bắt buộc header `Idempotency-Key`** để client gửi lại không tạo hai đơn. Khóa này chống trùng yêu cầu tạo đơn, khác `transaction.id` dùng chống xử lý trùng giao dịch thanh toán:

| Bước | Hành động | Bù trừ nếu bước sau thất bại |
|---|---|---|
| 1 | Chặn sớm bằng Lua trên `redis-commerce` (TTL 10 phút). Chỉ giảm tải; **không quyết định** quota | Lua lỗi hoặc Redis tạm lỗi thì vẫn đi tiếp bước 2, PostgreSQL quyết định |
| 2 | **Một transaction PostgreSQL** trong `commerce_db`: `UPDATE` có điều kiện kiểm `đã bán + giữ chỗ còn hiệu lực của đơn khác + n ≤ quota`, tạo bản ghi giữ chỗ có `expires_at = now + 10 phút` và đơn `PENDING_PAYMENT` | Lỗi thì cả transaction hủy, không để lại gì. Hết quota thì trả 409 `SOLD_OUT` |
| 3 | Sau khi commit mới trả 201 kèm **form checkout do commerce ký** (HMAC, `SEPAY_MERCHANT_SECRET`); khách được chuyển sang trang thanh toán của SePay | Khách không trả: đơn quá hạn xử lý ở bước 7 |

**Thanh toán và IPN:**

| Bước | Hành động | Bù trừ nếu bước sau thất bại |
|---|---|---|
| 4 | SePay gọi IPN (W1) qua nginx → API Gateway → commerce: `POST /api/commerce/payments/sepay/ipn` (trong commerce là `POST /payments/sepay/ipn`). Gateway chỉ chuyển tiếp. Kiểm header `X-Secret-Key` với `SEPAY_IPN_SECRET` bằng hàm so sánh chống timing attack; sai thì 401 | — |
| 5 | Phân nhánh theo `notification_type`: `ORDER_PAID` đi nhánh cấp vé; `TRANSACTION_VOID` không đi nhánh cấp vé | — |
| 6 | Nhánh `ORDER_PAID` trong **một transaction duy nhất**: `INSERT payments` với `transaction.id` **unique** (trùng thì trả 200 "đã xử lý" và dừng) → khóa dòng đơn → đối chiếu số tiền và `order_invoice_number` → kiểm quota và giữ chỗ trong PostgreSQL → kiểm trạng thái ngày thi đấu trong bảng trạng thái của commerce. Đủ điều kiện: đơn `PAID`, giữ chỗ chuyển thành đã bán (không cộng hai lần), sinh `tickets` có mã QR. Không đủ (hết quota hoặc ngày đã hủy): đơn `REFUND_PENDING` | Sập giữa chừng thì cả transaction hủy; IPN gửi lại hoặc job đối soát xử lý tiếp. Sau commit mới giảm số đang giữ trong Redis |

UNIQUE chỉ chống ghi trùng giao dịch; **chống bán vượt là việc của câu `UPDATE` có điều kiện** trên số đã bán và giữ chỗ, còn Lua trong Redis chỉ giảm tải cho PostgreSQL. Mọi transaction thanh toán (đơn `PENDING_PAYMENT` hay `PAID_LATE`) đều kiểm quota có điều kiện và trạng thái ngày.

**Quá hạn, thanh toán muộn và đối soát:**

| Bước | Hành động | Ghi chú |
|---|---|---|
| 7 | Job `expire-pending-orders` (mỗi phút) chuyển đơn quá 10 phút chưa trả sang `CANCELLED` cục bộ, nhả chỗ, xếp lệnh hủy gọi SePay (P) vào hàng đợi nền | Hàng đợi nền ≤ 2 req/s vì SePay API giới hạn 3 req/s mỗi IP; không gọi SePay cho từng đơn hết hạn |
| 8 | **`CANCELLED` chưa phải trạng thái kết thúc.** IPN đến muộn hoặc đối soát xác nhận đã trả thì đơn chuyển `PAID_LATE`; chỉ cấp vé khi `đã bán + giữ chỗ còn hiệu lực của đơn khác + n ≤ quota` **và** ngày thi đấu chưa hủy, ngược lại `REFUND_PENDING` | Tiền đến muộn vẫn được ghi nhận |
| 9 | **Job đối soát mỗi 15 phút** bằng `GET /v1/order` (có phân trang): quét cả đơn `CANCELLED` chưa xác định tiền, dùng cửa sổ quét chồng lấn và lưu mốc tiến độ bền, dùng chung bộ xử lý với IPN | Không phụ thuộc IPN gửi lại: tài liệu SePay không nêu lịch gửi lại IPN của cổng thanh toán |

Không đóng đơn chỉ vì một lần đối soát chưa thấy giao dịch: `CANCELLED` tiếp tục được đối soát và nhận IPN cho tới khi SePay xác nhận đơn đã hủy (trạng thái kết thúc) và đối soát không có giao dịch. Đơn chuyển khoản QR chưa trả được hủy bằng `POST /v1/order/cancel` (chỉ khi đơn chưa `CAPTURED`). Lý do cần tham số hết hạn: danh sách trường ký của form checkout không có tham số hết hạn thanh toán nên khách có thể trả sau khi giữ chỗ đã hết.

**Hoàn tiền** (khi đơn vào `REFUND_PENDING`, xem Saga 3):

- **Thẻ:** worker gọi void qua SePay (P). **Timeout hoặc mất kết nối khi void không được coi là thất bại**: đơn giữ `REFUND_PENDING`, worker đối soát kết quả void với SePay trước khi thử lại hoặc chuyển thủ công. "Lỗi 3 lần" chỉ đếm thất bại đã xác nhận; đủ 3 lần thì `REFUND_FAILED`, admin chuyển sang `REFUND_MANUAL`. Chỉ chuyển `REFUND_MANUAL` khi đã xác định giao dịch chưa được void hoặc hoàn thành công.
- **Chuyển khoản, hoặc thẻ đã quá hạn void:** đi thẳng `REFUND_MANUAL`. BTC chuyển trả qua ngân hàng và đối soát trên CMS; công việc có người duyệt, chứng từ và mã chuyển khoản (chống xử lý hai lần). **Chỉ khi BTC xác nhận đã chuyển trả trên Web quản trị** (`POST /refunds/:id/confirm`) thì đơn mới sang `REFUNDED`.

Tham khảo cách MMA làm: `api/services/Ticket/ticket-inventory-hold-service.js`,
`api/workers/ticket-expire-worker.js`.

## Saga 2 — Đặt hàng shop

Giống saga 1, khác ở chỗ giữ tồn kho sản phẩm (`products.stock`) thay vì chỗ ngồi, và không sinh
mã QR. Thanh toán qua SePay và dùng chung module `payments` với saga 1 (cùng form do commerce ký, cùng IPN `transaction.id` unique, cùng job đối soát).

## Saga 3 — Hủy hoặc đổi lịch ngày thi đấu

```mermaid
sequenceDiagram
  participant AD as Web quản trị
  participant CP as competition
  participant MQ as RabbitMQ
  participant CM as commerce
  participant WK as worker hoàn tiền
  participant SP as SePay
  AD->>CP: hủy hoặc đổi lịch ngày thi đấu
  CP->>CP: một transaction: ghi trạng thái ngày và dòng outbox
  CP-)MQ: relay phát E2 matchday.changed
  MQ-->>CP: publisher confirm, relay đánh dấu đã gửi
  MQ-)CM: giao message (có thể trùng)
  CM->>CM: một transaction: kiểm messageId và version của ngày, ghi processed_messages, đơn sang REFUND_PENDING
  CM-->>MQ: ack sau commit
  WK->>SP: void thẻ, hoặc giao việc REFUND_MANUAL
  Note over CM,MQ: Lỗi hạ tầng: thử lại 3 lần rồi DLQ<br/>Lỗi nghiệp vụ vĩnh viễn: vào DLQ ngay
```

- `CANCELLED`:
  - **Competition:** ghi trạng thái ngày và một dòng outbox trong **một transaction** nên không còn khoảng hở "đã commit nhưng chưa gửi event". Relay phát `E2` qua RabbitMQ (queue `commerce.matchday-changed`) và chỉ đánh dấu outbox đã gửi **sau khi broker xác nhận** (≤ 5 giây); chưa xác nhận thì gửi lại.
  - **Commerce:** trong **một transaction** kiểm `messageId` (unique) và số phiên bản theo ngày, ghi `processed_messages`, cập nhật bảng trạng thái ngày thi đấu (khóa bán vé của ngày đó), chuyển mọi đơn `PAID` (kể cả `PAID` phát sinh trong khoảng trễ đồng bộ) sang `REFUND_PENDING` và vô hiệu vé (`VOID`). Message trùng hoặc cũ thì bỏ qua. **Commerce ack ngay sau commit**; hoàn tiền không giữ message.
  - **Worker hoàn tiền** xử lý sau, theo loại thanh toán: thẻ thì void (`REFUNDED`); thất bại 3 lần đã xác nhận thì `REFUND_FAILED`; chuyển khoản hoặc thẻ quá hạn void thì `REFUND_MANUAL` (BTC chuyển trả, xác nhận trên CMS thì `REFUNDED`). Chi tiết ở Saga 1.
  - Ví dụ 2.000 vé đã bán với ngân sách 2 req/s: 2.000 / 2 = 1.000 giây, khoảng 17 phút chỉ là **cận dưới thời gian gửi yêu cầu**; thời gian hoàn tất còn gồm retry và đối soát.
- `RESCHEDULED`: `commerce` cập nhật `matchday_date_snapshot` của các loại vé và bảng trạng thái ngày, vé vẫn hợp lệ.
- **Khoảng trễ đồng bộ:** commerce chỉ ngừng cấp vé khi đã áp dụng `E2`. Trong khoảng trễ, đơn `PENDING_PAYMENT` hoặc IPN đến trước `E2` vẫn có thể được cấp vé; khi `E2` đến, các đơn `PAID` đó cũng chuyển `REFUND_PENDING` và vé bị vô hiệu.
- **Thứ tự:** `E2` mang **số phiên bản theo ngày** để hai lần đổi lịch đến đảo thứ tự không ghi đè nhau.
- **DLQ:** queue lỗi `commerce.matchday-changed.dlq`. Lỗi hạ tầng thử lại tối đa 3 lần rồi vào DLQ; lỗi nghiệp vụ vĩnh viễn vào DLQ ngay (không retry). DLQ được xử lý lại bằng tay.
- Event trùng: bị chặn bởi `processed_messages.message_id` (unique) và số phiên bản theo ngày.

## Saga 4 — Mở trận

Mỗi lần mở có `openId` ổn định do laptop sân sinh. Writer chịu trách nhiệm cho cả `S1a` và hoàn tác `S1b`, trong ngân sách đồng bộ chung 4 giây cho một yêu cầu V (mỗi lượt S1 tối đa 3 giây, không thử lại đồng bộ).

| Tình huống | Xử lý |
|---|---|
| Trước khi gọi `S1a` | Writer lưu bản ghi điều phối `{matchId, openId, state}` vào `redis-scoring` (AOF `appendfsync always`) và chỉ gọi `S1a` sau khi Redis xác nhận đã lưu. Không lưu được thì không gọi `S1a`, trả lỗi để laptop mở tạm và giữ nợ |
| `S1a match.start` timeout nhưng `competition` đã ghi `FIGHTING` | Laptop gửi lại **cùng `openId`** (mất mạng hoặc chưa biết kết quả thì không đổi `openId`); `S1a` gọi lại an toàn nên trả đúng dữ liệu cũ |
| `S1a` thành công nhưng ghi hồ sơ `match_scores` ở Mongo lỗi | Writer gọi `S1b match.abort` kèm `openId` để đưa trận về `SCHEDULED` và trả lỗi rõ ràng cho laptop. Chỉ khi đó laptop mới sinh `openId` mới. `competition` chỉ hủy khi `openId` khớp lần mở hiện tại, nên `S1b` của lần mở cũ đến muộn không ảnh hưởng lần mở mới |
| `S1b` hết hạn hoặc hết ngân sách mà chưa rõ kết quả | Không coi là thất bại. Writer chuyển bản ghi điều phối sang **chờ hủy** (`PENDING`, ghi bền trước) và job thử lại `S1b` (gọi lại an toàn) cho đến khi `competition` xác nhận. Trong lúc chờ hủy, laptop gửi lại cùng `openId` chỉ tiếp tục hoàn tác, không mở song song; `S1a` mang `openId` mới nhận 503 cho tới khi `S1b` của `openId` cũ được xác nhận |
| Mất mạng, writer/`competition` không trả lời trong 3 giây ở phía sân, hoặc laptop nhận lỗi rõ ràng (ví dụ lỗi ghi `match_scores` đã hoàn tác ở dòng trên) | Laptop **mở tạm, báo sau**: cho chấm tiếp và ghi nợ "gọi `S1` `match.start`" ở `redis-venue`. Mốc 3 giây chỉ quyết định chuyển sang mở tạm, không chứng minh server đã thất bại. Có mạng lại thì nợ `S1` đi trước (qua V, writer gọi `S1a`), rồi tới thao tác chấm |
| `competition` từ chối `S1` nợ (ví dụ BTC vừa hủy trận) | Ghi `result_conflicts` để admin xử lý |
| Trận bị bỏ dở (mất điện, mở nhầm) | Trọng tài bấm hủy trên cổng Trọng tài → `S1b match.abort` kèm `openId` |
| `scoring` sập hẳn, trận kẹt ở `FIGHTING` | CMS có danh sách "trận FIGHTING quá 30 phút" và nút "đặt lại trận" trong `competition` |

## Saga 5 — Chốt kết quả trận (outbox)

```mermaid
sequenceDiagram
  participant SC as scoring writer
  participant M as Mongo
  participant MQ as RabbitMQ
  participant CP as competition
  SC->>M: checkpoint + result + resultVersion, resultPublished=false
  SC-)MQ: E1 match.finished
  MQ-->>SC: publisher confirm
  SC->>M: resultPublished=true chỉ khi resultVersion bằng version vừa được xác nhận
  Note over SC,M: Sập giữa hai bước: job mỗi 10 giây tìm<br/>status=FINISHED, resultPublished=false rồi gửi lại
  MQ-)CP: giao message (có thể trùng)
  CP->>CP: một transaction: kiểm và áp dụng, version nhỏ hơn hoặc bằng bản đã lưu thì bỏ qua
```

Quy tắc outbox:

- Writer chỉ đặt `resultPublished=true` nếu `resultVersion` **bằng version vừa được broker xác nhận**, để xác nhận của bản cũ không che bản sửa mới.
- `competition` kiểm và áp dụng trong **một transaction**, bỏ qua khi version đến nhỏ hơn hoặc bằng version đã lưu (bằng nhau cũng bỏ).

Sửa kết quả: `scoring` tăng `resultVersion`, thêm vào `corrections[]`, gửi lại `E1`. `competition`
chỉ chấp nhận khi trận kế tiếp còn `SCHEDULED`; ngược lại ghi `result_conflicts`. Đây là **giới hạn
có chủ đích** và được nêu trong báo cáo.

## Lịch nháp, chốt lịch và sinh lại nhánh (trong `competition`)

Không phải saga liên service, nhưng có bước nhiều bảng phải nguyên tử. Tên bảng xem [02](02-du-lieu-tung-service.md).

| Thao tác | Cách làm | Khi lỗi hoặc xung đột |
|---|---|---|
| Lưu lịch nháp | `PUT /schedule-drafts/:matchdayId` ghi đè JSONB của `schedule_drafts` kèm `version` (khóa lạc quan) | Lưu với `version` cũ: 409. Xóa hoặc sinh lại bản nháp bị chặn khi ngày đã có trận `FIGHTING` hoặc `FINISHED` |
| Chốt lịch | **Một transaction** chép nháp vào `matches.mat_id`, `matches.order_no`, tăng `schedule_version`, ghi `schedule_published_at`; sau đó chụp bản lịch sang Mongo `published_schedules` | Transaction lỗi thì không ghi gì vào `matches` |
| Sinh lại nhánh | `categories.bracket_version`; một transaction xóa trận của hạng mục rồi sinh lại, **chỉ khi mọi trận của hạng mục còn `SCHEDULED`** | Đã có trận đấu: chỉ hoán đổi VĐV giữa các ô vòng 1 chưa đấu, xử thua (walkover) hoặc truất quyền |

