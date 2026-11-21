# 03 — Giao tiếp giữa service

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

## Danh sách đóng

Đây là **toàn bộ** chỗ các service phụ thuộc nhau. Muốn thêm lời gọi mới phải sửa bảng này
trước khi code.

| Mã | Kiểu | Từ → Đến | Tên message | Khi nào | Timeout |
|---|---|---|---|---|---|
| S1a | TCP, đồng bộ | `scoring` (writer) → `competition` | `match.start` | Trọng tài mở trận trên cổng Trọng tài theo hiệu lệnh của trọng tài chính (có thể gọi muộn: "mở tạm, báo sau") | 3 giây mỗi lượt; ngân sách đồng bộ chung 4 giây cho một yêu cầu V |
| S1b | TCP, đồng bộ | `scoring` (writer) → `competition` | `match.abort` | Hủy mở trận (lỗi giữa chừng, mở nhầm) | 3 giây mỗi lượt; nằm trong ngân sách chung 4 giây |
| S2 | TCP, đồng bộ | `commerce` → `competition` | `matchday.get` | BTC tạo loại vé | 3 giây mỗi lượt; hạn tổng 8 giây |
| E1 | RabbitMQ | `scoring` → `competition` | `match.finished` | Trọng tài chốt kết quả theo phán quyết của trọng tài chính (hoặc sửa kết quả) | Xác nhận publish 5 giây |
| E2 | RabbitMQ | `competition` → `commerce` | `matchday.changed` | Ngày thi đấu bị hủy hoặc đổi lịch | Xác nhận publish 5 giây |
| W1 | Webhook (HTTP, chờ 200) | SePay → nginx → gateway → `commerce` | IPN (`POST /api/commerce/payments/sepay/ipn`) | Kết quả thanh toán | Gateway 10 giây |

`identity` **không bị service nào gọi** lúc đang chạy: các service tự kiểm tra JWT bằng public key.

Gateway chỉ chuyển tiếp W1 (không thêm nghiệp vụ); `commerce` tự kiểm secret của IPN (xem [05](05-xac-thuc-phan-quyen.md)).

### Ký hiệu mô tả (không phải hợp đồng)

P, V, B chỉ để đọc sơ đồ và đặt timeout. Chúng **không** thuộc danh sách đóng ở trên: P gọi ra hệ thống
ngoài, V có cả hai đầu đều là `scoring`, B là việc sao lưu.

| Mã | Kiểu | Từ → Đến | Nội dung | Timeout / nhịp |
|---|---|---|---|---|
| P | HTTPS | `commerce` → SePay | Tra cứu, hủy, void đơn (form checkout do `commerce` tự ký, không phải lời gọi mạng P) | 5 giây; hàng đợi nền tối đa 2 req/s |
| V | HTTPS, nội bộ `scoring` | laptop sân → nginx → gateway → `scoring` writer | Thao tác chấm và lời gọi S1 đang nợ. Gateway kiểm token thiết bị (`DEVICE_TOKEN`) và giới hạn tần suất; không có đường nginx → writer trực tiếp | 5 giây mỗi lần gửi; mất mạng thì worker 8 giây gửi lại |
| B | Sao lưu | Lớp dữ liệu → Cloud Storage | `pg_dump`, `mongodump`; snapshot ổ đĩa do Compute Engine lưu theo lịch | Hằng ngày |

**Laptop sân không gọi S1 thẳng vào `competition`.** Lời gọi S1 đang nợ đi theo kênh V, rồi writer gọi S1
(TCP) bên trong mạng backend. Nhờ vậy laptop chỉ cần HTTPS ra ngoài, cổng TCP 4002 của `competition`
không phải mở ra Internet.

## Hợp đồng chi tiết

Kiểu dữ liệu của mọi message đặt trong `libs/contracts`, dùng chung cho bên gửi và bên nhận.

### S1a `match.start`

```ts
// Yêu cầu
{
  matchId: string;
  requestedBy: string;            // refereeId của Trọng tài, lấy từ phiên cổng Trọng tài ở laptop sân (không có userId)
  openId: string;                 // mã ổn định của một lần mở trận, do laptop sân sinh
  // + 2 trường KHÔNG bắt buộc: thảm thực tế và thứ tự thực tế của trận
  //   (tên trường chốt khi viết mã)
}

// Trả về
{
  matchId: string;
  eventId: string; matchdayId: string; matId: string; categoryId: string;
  red:  { registrationId: string; athleteName: string; clubName: string };
  blue: { registrationId: string; athleteName: string; clubName: string };
  durationSec: number;            // thời lượng hiệp chính theo hạng mục
  extraDurationSec: number;       // thời lượng hiệp phụ khi hòa
  headRefereeUserId: number;      // để scoring kiểm tra người mở trận có được phân công
  judgeSeats: string[];           // các ghế giám định của trận
}
```

- `competition` chuyển trận sang `FIGHTING` rồi trả dữ liệu.
- **Gọi lại an toàn**: gửi lại cùng `matchId` **và** cùng `openId` thì trả lại kết quả của đúng lần mở đó, không tạo
  lần mở mới. Nhờ vậy khi timeout mà `competition` thực ra đã ghi xong, gọi lại không sinh sai lệch. Hai yêu cầu
  cùng `matchId` nhưng khác `openId` không phải yêu cầu trùng; nếu lần mở cũ còn chờ hủy, writer trả 503 cho
  yêu cầu mang `openId` mới cho tới khi S1b của lần mở cũ được xác nhận.
- Laptop gửi lại do mất mạng hoặc chưa biết kết quả thì **giữ nguyên `openId`**. Chỉ sinh `openId` mới
  sau khi writer trả lỗi rõ ràng là lần trước đã hoàn tác.
- Lỗi nghiệp vụ (trận chưa đủ hai VĐV, trận đã kết thúc, người mở không được phân công) trả về lỗi có mã.
  Nếu `competition` từ chối S1 nợ (ví dụ BTC vừa hủy trận) thì ghi `result_conflicts` để admin xử lý.

### S1b `match.abort`

```ts
{ matchId: string; reason: string; requestedBy: string; openId: string }   // requestedBy = refereeId từ phiên PIN
```

Đưa trận từ `FIGHTING` về `SCHEDULED`. Gọi lại an toàn. **Chỉ hủy khi `openId` khớp lần mở hiện tại**,
nên S1b của một lần mở cũ đến muộn không tác động lên lần mở mới. Không dùng cho bỏ cuộc, truất quyền hay
chấn thương: các trường hợp đó vẫn là kết quả trận và đi qua `E1`.

Nếu S1b hết hạn mà chưa rõ kết quả thì **không coi là thất bại**: writer ghi bền trạng thái "chờ hủy"
vào bản ghi điều phối trong `redis-scoring`, job thử lại S1b cho đến khi `competition` xác nhận (xem [04](04-saga-va-hoan-tac.md)).

### S2 `matchday.get`

```ts
// Yêu cầu
{ matchdayId: string }
// Trả về
{ matchdayId: string; eventId: string; eventName: string; date: string; status: 'SCHEDULED' | 'CANCELLED' | 'RESCHEDULED' }
```

Chỉ cho tạo loại vé khi `status = SCHEDULED`. Fan mua vé **không** gọi `S2`.

### E1 `match.finished`

```ts
{
  messageId: string;              // uuid, dùng để log và truy vết
  matchId: string;
  resultVersion: number;          // 1 cho kết quả đầu tiên, tăng 1 mỗi lần sửa
  winnerSide: 'RED' | 'BLUE';
  method: 'POINTS' | 'SUBMISSION' | 'DISQUALIFICATION' | 'WALKOVER' | 'INJURY' | 'REFEREE_DECISION';
  finishTimeSec: number;
  score: { red: number; blue: number };
  occurredAt: string;
}
```

Quy tắc phía gửi (outbox gọn): writer ghi kết quả và `resultPublished = false`, phát E1 rồi chờ broker xác nhận
(5 giây). Writer chỉ đặt `resultPublished = true` khi `resultVersion` **bằng đúng version vừa được broker xác nhận**,
để xác nhận của bản cũ không che bản sửa mới. Job gửi lại mỗi 10 giây bắt trường hợp sập giữa chừng.

Bên nhận (`competition`) xử lý trong **một transaction**:

1. Đọc `matches.result_version`. Nếu `resultVersion` gửi đến **không lớn hơn** thì bỏ qua (event trùng).
2. Nếu đây là bản sửa (version > 1) mà trận kế tiếp đã khác `SCHEDULED` thì **không áp dụng**,
   ghi vào `result_conflicts` để admin xử lý tay.
3. Ghi kết quả, `status = FINISHED`, cập nhật `result_version`.
4. Đưa người thắng vào trận kế tiếp bằng cách **gán thẳng vào ô** `next_slot` của `next_match_id`
   (không thêm vào danh sách), nên chạy lại cũng không sai.

### E2 `matchday.changed`

```ts
{
  messageId: string;
  matchdayId: string;
  change: 'CANCELLED' | 'RESCHEDULED';
  newDate?: string;               // có khi RESCHEDULED
  reason: string;
  occurredAt: string;
  // + số phiên bản theo ngày (tên trường chốt khi viết mã):
  //   để hai lần đổi lịch đến đảo thứ tự không ghi đè nhau
}
```

Phía gửi dùng **outbox**: `competition` ghi trạng thái ngày và một dòng outbox trong `competition_db` trong
**một transaction**, nên không còn khoảng hở "đã commit nhưng chưa gửi event". Relay phát E2 và chỉ đánh dấu
outbox đã gửi sau khi broker xác nhận (5 giây); chưa xác nhận thì gửi lại.

Bên nhận (`commerce`) trong **một transaction**: kiểm `messageId` UNIQUE và số phiên bản theo ngày (message trùng
hoặc cũ thì bỏ qua), ghi `processed_messages`, cập nhật bảng trạng thái ngày thi đấu và chuyển các đơn `PAID`
sang `REFUND_PENDING`. **Ack sau khi commit**, trước khi hoàn tiền chạy: worker hoàn tiền xử lý sau nên hoàn
tiền không giữ message. Saga hủy/hoàn tiền xem [04](04-saga-va-hoan-tac.md).

## Hạ tầng message

| Thành phần | Cấu hình |
|---|---|
| TCP | `competition` là hybrid app: HTTP cổng 3002 cho gateway, TCP cổng 4002 chỉ trong network nội bộ. `scoring` và `commerce` không mở cổng TCP vì không ai gọi đồng bộ sang chúng |
| RabbitMQ | Mỗi event có đúng một bên nhận, nên dùng thẳng **queue durable** của NestJS RMQ transport: `competition.match-finished`, `commerce.matchday-changed`. Nếu sau này một event có nhiều bên nhận thì chuyển sang topic exchange |
| Xác nhận | Bên nhận ack thủ công **sau khi** transaction commit. Với E2, ack ngay sau khi ghi `REFUND_PENDING`, không chờ hoàn tiền |
| Hàng đợi lỗi | Queue `commerce.matchday-changed` có DLQ `commerce.matchday-changed.dlq`. **Lỗi hạ tầng**: thử lại tối đa 3 lần rồi chuyển vào DLQ. **Lỗi nghiệp vụ vĩnh viễn**: vào DLQ ngay, không thử lại. DLQ được **xử lý lại bằng tay**. Cách làm (đã thử trên RabbitMQ 4.4.0, 15/11/2026): quorum queue với `x-delivery-limit: 3` và dead-letter sang DLQ; lỗi hạ tầng gọi `reject(msg, true)` (giao 4 lần rồi vào DLQ), lỗi nghiệp vụ gọi `nack(msg, false, false)`. Không dùng `nack(msg, false, true)` cho lỗi hạ tầng: từ 4.3 lệnh này không tính vào giới hạn, tin bị giao lại liên tục |
| Bên gửi | Bật publisher confirm; chỉ coi là đã gửi khi broker xác nhận (5 giây) |
| Lưu bền | Cả 3 queue (`competition.match-finished`, `commerce.matchday-changed` và DLQ) khai báo **durable**; mọi tin E1, E2 gửi ở chế độ **persistent** (`persistent: true`, tức `deliveryMode: 2`), nên broker ghi tin xuống đĩa trước khi gửi publisher confirm. Thư mục dữ liệu RabbitMQ gắn volume `rabbitmq_data` (xem [07](07-trien-khai-docker.md)). Thiếu một trong ba thì RabbitMQ khởi động lại có thể mất tin đã xác nhận, trong khi bên gửi đã đánh dấu đã gửi nên không gửi lại |

## Timeout

Mọi lời gọi có timeout. **3 giây là timeout mỗi lượt** của S1 và S2, không phải tổng thời gian. Tổng thời gian
một lời gọi, gồm cả thử lại, phải nhỏ hơn hạn của tầng gọi nó, và lượt thử lại chỉ bắt đầu khi hạn tổng còn đủ
cho cả lượt đó.

### Quy tắc thử lại (giả định, nhóm chốt khi viết mã)

| Lời gọi | Timeout mỗi lần | Thử lại | Điều kiện / khi hết thời gian |
|---|---|---|---|
| Gateway → service (HTTP) | 10 giây | **Không** | Gateway không retry; chỉ retry ở một tầng (service gọi). Hết hạn trả `504` cho client |
| Gateway → `scoring` live (WebSocket khán giả) | Ping/pong 25 giây (cấu hình kế thừa, báo cáo chưa chốt) | Không | App người hâm mộ nối lại và tải lại snapshot. Tablet không đi qua gateway: tablet nối laptop sân qua LAN |
| S2 | 3 giây mỗi lượt, hạn tổng 8 giây | Tối đa 2 lần thử lại (3 lượt), backoff 200 ms → 400 ms có jitter | Chỉ khi timeout, mất kết nối hoặc 503; không thử lại 4xx. Hai lượt đầu cùng timeout 3 giây thì không còn đủ hạn 8 giây cho lượt thứ ba |
| S1a, S1b (writer, qua V) | 3 giây mỗi lượt, ngân sách chung 4 giây | Không thử lại đồng bộ | Laptop gửi lại cùng `openId`, job "chờ hủy" thử lại S1b; chỉ gửi lại khi timeout, mất kết nối, 503 hoặc 504, không gửi lại 4xx |
| P (SePay) | 5 giây | Tối đa 2 lần | Chỉ thao tác idempotent (tra cứu, hủy, void); không thử lại thao tác thiếu khóa idempotency. Form checkout do commerce tự ký, không phải lời gọi mạng P nên không có timeout |
| V | 5 giây | Worker 8 giây gửi lại theo số thứ tự | Thử lại đến khi nhận ack |
| Gửi E1 lên broker | Chờ xác nhận 5 giây | Job gửi lại mỗi 10 giây (cờ `resultPublished = false`) | Đến khi broker xác nhận |
| Gửi E2 lên broker | Chờ xác nhận 5 giây | Relay gửi lại | Đến khi broker xác nhận (outbox) |

**Chỉ retry ở một tầng** vì nếu 5 tầng, mỗi tầng thử lại 3 lần thì cơ sở dữ liệu chịu 3^5 = 243 lần tải.

### Ngân sách thời gian

- **S2 có hạn tổng 8 giây** (dưới 10 giây của gateway): lượt 1 (3 giây) + chờ 200 ms + lượt 2 (3 giây) = 6,2 giây;
  lượt 3 cần thêm 3,4 giây nên không chạy.
- **Một lần xử lý yêu cầu V có ngân sách đồng bộ chung 4 giây**, gồm ghi điều phối, S1a, ghi MongoDB và hoàn tác
  nếu còn thời gian. Không cấp ngân sách 4 giây mới trong cùng yêu cầu. Không đủ thời gian cho S1b thì giữ
  "chờ hủy" bền và job tiếp tục.
- Mốc mở tạm 3 giây ở phía sân độc lập với thời gian xử lý ở backend: chỉ quyết định chuyển sang mở tạm,
  không chứng minh server đã thất bại.

### Circuit breaker và bulkhead (giả định, nhóm chốt khi viết mã)

- **Circuit breaker** bọc S2 và P, đếm **từng lượt gọi thực tế** đến dependency, không đếm theo yêu cầu nghiệp vụ.
  Mạch mở khi ≥ 50% lượt gọi lỗi hạ tầng (timeout, mất kết nối, 5xx) trong cửa sổ 10 giây và có ≥ 10 lượt gọi.
- Khi mạch mở thì dừng vòng thử lại và trả 503 ngay; 503 do mạch mở không bị thử lại trong cùng yêu cầu.
- Mở 30 giây rồi chuyển half-open cho đúng 1 lượt gọi thật, không thử lại: thành công thì đóng mạch và đặt lại
  thống kê, lỗi hạ tầng thì mở lại 30 giây. Lỗi 4xx nghiệp vụ không tính là lỗi.
- **Bulkhead**: tối đa 10 lời gọi SePay đồng thời mỗi bản `commerce`, tách pool khỏi lời gọi nội bộ.

### Phân biệt lỗi và `/health`

| Tình huống | Trả về | Thử lại? |
|---|---|---|
| Vi phạm nghiệp vụ | 4xx kèm mã lỗi | Không |
| Dependency không sẵn sàng, từ chối kết nối, circuit mở | 503 | Theo bảng trên |
| Chờ quá hạn hoặc hết ngân sách do chờ | 504 | Theo bảng trên |

Với S1a, S1b: cả 503 lẫn 504 đều không làm mất dữ liệu; laptop giữ nợ và gửi lại cùng `openId` (worker 8 giây), hoặc job "chờ hủy" đảm nhận.

`GET /health` mỗi service: 200 khi sẵn sàng, 503 khi một phụ thuộc bắt buộc của vai trò đó không dùng được.
Service nghiệp vụ kiểm kho của chính nó, `scoring` live kiểm `redis-scoring`, gateway không có kho nên chỉ kiểm
tiến trình và cấu hình route.

### Biến môi trường liên quan

Địa chỉ mọi service và kho dữ liệu lấy từ biến môi trường, không đóng sẵn trong mã:

| Biến | Dùng ở | Ý nghĩa |
|---|---|---|
| `IDENTITY_URL`, `COMPETITION_URL`, `COMMERCE_URL`, `SCORING_WRITER_URL`, `SCORING_LIVE_URL` | API Gateway | Địa chỉ đích của từng route |
| `COMPETITION_TCP_HOST`, `COMPETITION_TCP_PORT` | `scoring` writer, `commerce` | Địa chỉ TCP để gọi S1, S2 |
| `DATABASE_URL` | `identity`, `competition`, `commerce` | PostgreSQL |
| `MONGO_URL` | `scoring`, `competition` | MongoDB |
| `REDIS_URL` | `scoring`, `commerce`, laptop sân | Redis của từng vai trò |
| `RABBITMQ_URL` | `scoring`, `competition`, `commerce` | Broker E1, E2 |
| `SEPAY_BASE_URL` | `commerce` | Địa chỉ API SePay (P) |
| `SEPAY_MERCHANT_ID`, `SEPAY_MERCHANT_SECRET` | `commerce` | Ký form checkout và gọi API SePay |
| `SEPAY_IPN_SECRET` | `commerce` | Chỉ kiểm IPN (W1); merchant cấu hình IPN Auth Type = SECRET_KEY |
| `CLOUD_API_URL`, `DEVICE_TOKEN` | laptop sân | Địa chỉ `https://api.<tên miền>` của backend trên VPS (bản bảo vệ và vận hành mục tiêu như nhau) và token thiết bị cho kênh V |

Mọi lời gọi TCP đi qua helper `withTimeout()` trong `libs/utils` để không ai quên timeout.

## Ba luồng chính

### Luồng 1 — Chấm điểm và cập nhật sơ đồ

Tablet giám định chỉ nói chuyện với **laptop sân** qua LAN (HTTP + WebSocket), không cần Internet. Laptop đẩy
lên `scoring` writer qua kênh V. Chia ba đoạn: mở trận, chấm điểm, chốt kết quả.

#### 1a — Mở trận

```mermaid
sequenceDiagram
  autonumber
  participant HR as Tablet cổng Trọng tài
  participant L as Laptop sân
  participant GW as nginx và Gateway
  participant W as scoring writer
  participant R as redis-scoring
  participant M as Mongo match_scores
  participant CP as competition

  HR->>L: mở trận (LAN)
  L->>L: kiểm trận trong gói ngày, sinh openId
  L->>GW: V: open kèm openId và DEVICE_TOKEN
  GW->>W: proxy (kiểm token thiết bị, giới hạn tần suất)
  W->>R: lưu bản ghi điều phối (matchId, openId, state)
  W->>CP: S1a match.start kèm openId (3s mỗi lượt, ngân sách chung 4s)
  CP-->>W: FIGHTING và bản sao trận
  W->>M: tạo match_scores (LIVE)
  alt ghi MongoDB thành công
    W-->>L: ack đã mở
  else ghi MongoDB lỗi, S1b được xác nhận trong ngân sách
    W->>CP: S1b match.abort kèm openId
    CP-->>W: đã hủy lần mở, trận về SCHEDULED
    W-->>L: lỗi rõ ràng, lần trước đã hoàn tác
  else ghi MongoDB lỗi, S1b hết hạn hoặc hết ngân sách
    W->>R: ghi bền trạng thái chờ hủy (PENDING)
    Note over W,CP: job thử lại S1b cùng openId đến khi competition xác nhận
  end
  Note over HR,L: Độc lập với xử lý ở backend: mất mạng hoặc 3s phía sân không có trả lời thì laptop mở tạm,<br/>ghi nợ S1 vào redis-venue, worker 8s gửi lại cùng openId, nợ S1 đi trước thao tác chấm
```

- Writer chỉ gọi S1a sau khi `redis-scoring` (AOF `appendfsync always`) xác nhận đã lưu bản ghi điều phối.
  Không lưu được thì không gọi S1a, trả lỗi để laptop mở tạm và giữ nợ.
- Writer chỉ ack "đã mở" sau khi `match_scores` ghi xong.
- Nếu `openId` cũ còn "chờ hủy", writer trả 503 cho S1a mang `openId` mới cho tới khi S1b của `openId` cũ
  được xác nhận.
- Khi đang chờ hủy, laptop gửi lại cùng `openId` (giữ nguyên khi mất mạng hoặc chưa biết kết quả) chỉ tiếp tục
  hoàn tác, không mở song song.

#### 1b — Chấm điểm và phát cho khán giả

```mermaid
sequenceDiagram
  autonumber
  participant J as Tablet giám định
  participant L as Laptop sân
  participant RV as redis-venue
  participant GW as nginx và Gateway
  participant W as scoring writer
  participant R as redis-scoring
  participant LV as scoring live
  participant APP as Mobile app

  J->>L: thao tác chấm (clientEventId, số thứ tự n theo ghế và hiệp)
  L->>RV: ghi điểm và hàng nợ
  L->>GW: V: đẩy thao tác n
  GW->>W: proxy
  W->>R: chống trùng theo số thứ tự, cộng điểm
  W-)R: publish pub/sub (snapshot đầy đủ của thảm)
  R-)LV: giao tin
  LV-->>APP: socket score.updated
  W-->>L: ack n
  L->>RV: xóa nợ đến n
```

- Mỗi thao tác mang `clientEventId` và **số thứ tự theo ghế và hiệp**. Writer chống trùng theo số thứ tự trong
  `redis-scoring`, nên gửi lại không cộng hai lần. Ack theo số thứ tự cho phép laptop xóa nợ từng phần.
- **Mất mạng**: worker trên laptop gửi lại phần nợ mỗi **8 giây** (giống MMA), có cờ chống hai lượt chạy chồng
  nhau. **Gửi S1 nợ trước**, rồi mới đến thao tác chấm theo thứ tự.
- **Đối chiếu hiệp**: trước khi Trọng tài duyệt hiệp, writer đối chiếu số thứ tự đã nhận của từng ghế.
  Thiếu số thì chưa duyệt, yêu cầu laptop gửi lại phần thiếu.
- **Checkpoint**: chỉ khi checkpoint của hiệp (tổng điểm đã duyệt và số thứ tự cuối mỗi ghế) được ghi vào MongoDB
  với `w:majority` thì laptop mới xóa dữ liệu hiệp đó. `w:majority` chỉ bảo đảm dữ liệu đã đến MongoDB được lưu
  bền; chính bước đối chiếu mới bảo đảm không mất điểm, với điều kiện laptop còn dữ liệu của hiệp.
- **Phát điểm**: Redis pub/sub giao **tối đa một lần**. Mỗi tin mang trạng thái đầy đủ của thảm nên tin mất được
  sửa bởi tin sau.
- **Đồng bộ snapshot** (không hở giữa hai bước): bản `scoring` live hoặc client mới **đăng ký nhận tin trước,
  đệm tin, rồi mới lấy snapshot có số phiên bản và bỏ các tin cũ hơn**. Client còn đối chiếu định kỳ (mỗi vài
  chục giây) và tải lại khi nối lại.
- Khán giả chỉ dùng transport **WebSocket**, nên không cần sticky session và không dùng Socket.IO Redis adapter.

#### 1c — Chốt kết quả và phát E1

```mermaid
sequenceDiagram
  autonumber
  participant HR as Tablet cổng Trọng tài
  participant L as Laptop sân
  participant W as scoring writer
  participant M as Mongo match_scores
  participant MQ as RabbitMQ
  participant CP as competition
  participant LV as scoring live
  participant APP as Mobile app

  HR->>L: duyệt hiệp, chốt kết quả
  L->>W: V: approve và finish
  W->>M: checkpoint w:majority, result, resultVersion, resultPublished=false
  W-->>L: ack (laptop được xóa dữ liệu hiệp)
  W-)MQ: E1 match.finished (chờ xác nhận 5s)
  MQ-->>W: broker xác nhận
  W->>M: resultPublished=true (chỉ khi đúng resultVersion đã xác nhận)
  MQ-)CP: giao message
  CP->>CP: 1 transaction: kết quả và đưa người thắng vào vòng sau
  W-)LV: qua Redis pub/sub, tin match.finished (snapshot cuối)
  LV-->>APP: socket match.finished, app tải lại sơ đồ
```

Nếu `competition` sập, trận vẫn chốt được ở writer; job gửi lại E1 mỗi 10 giây, bật lại thì sơ đồ tự cập nhật.

### Luồng 2 — Mua vé (saga)

Xem [04-saga-va-hoan-tac.md](04-saga-va-hoan-tac.md#saga-1--mua-vé).

### Luồng 3 — Hủy hoặc đổi lịch ngày thi đấu

```mermaid
sequenceDiagram
  autonumber
  participant WEB as Web quản trị
  participant GW as Gateway
  participant CP as competition
  participant MQ as RabbitMQ
  participant CM as commerce
  participant SP as SePay

  WEB->>GW: POST /api/competition/matchdays/:id/cancel
  GW->>CP: proxy
  CP->>CP: 1 transaction: matchday = CANCELLED và dòng outbox
  CP-)MQ: relay phát E2 matchday.changed (chờ xác nhận 5s)
  MQ-->>CP: broker xác nhận, đánh dấu outbox đã gửi
  MQ-)CM: giao message
  CM->>CM: 1 transaction: kiểm messageId và version ngày, ghi processed_messages, cập nhật trạng thái ngày, đơn PAID thành REFUND_PENDING và vé VOID
  CM-->>MQ: ack sau khi commit
  loop worker hoàn tiền, mỗi đơn REFUND_PENDING
    CM->>SP: P void đơn thẻ trước quyết toán (5s, circuit breaker)
    Note over CM,SP: Timeout hoặc mất kết nối không coi là thất bại: giữ REFUND_PENDING, đối soát kết quả void trước khi thử lại
    CM->>CM: void thành công thì REFUNDED. 3 thất bại đã xác nhận thì REFUND_FAILED
    CM->>CM: chuyển khoản hoặc thẻ quá hạn void thì REFUND_MANUAL, BTC xác nhận đã chuyển trả thì REFUNDED
  end
```

- Ack nằm **ngay sau commit ghi `REFUND_PENDING`**, không chờ hoàn tiền (trước đây ack sau hoàn tiền).
- Message trùng hoặc cũ (số phiên bản theo ngày nhỏ hơn hoặc bằng đã lưu) thì bỏ qua và vẫn ack.
- Lỗi hạ tầng khi xử lý E2: thử lại tối đa 3 lần rồi vào `commerce.matchday-changed.dlq`; lỗi nghiệp vụ
  vĩnh viễn vào DLQ ngay; DLQ xử lý lại bằng tay.
- Hoàn tiền: thẻ thì void qua SePay (P); chuyển khoản hoặc thẻ quá hạn void thì đi thẳng `REFUND_MANUAL`
  (BTC chuyển trả qua ngân hàng và đối soát trên CMS). Chi tiết ở [04](04-saga-va-hoan-tac.md).
