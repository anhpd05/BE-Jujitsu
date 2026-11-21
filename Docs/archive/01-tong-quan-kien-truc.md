# 01 — Tổng quan kiến trúc

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

## Bối cảnh

ViJJ có hai phân hệ (theo tài liệu bài toán):

1. **Quản lý và chấm điểm giải đấu (B2B)**: BTC, trọng tài, giám định, nhân viên vận hành.
2. **App người hâm mộ (B2C)**: người hâm mộ xem lịch, sơ đồ, điểm trực tiếp, mua vé, mua hàng.

Quy mô mục tiêu: khoảng **800.000 tài khoản**, theo cỡ app MMA (số do đội phát triển ViMMA cung cấp, chưa có nguồn công khai; các hệ số suy ra từ đó là giả định GĐ, xem báo cáo giữa kì mục 5.2).

Phía client gồm **Web quản trị** (Next.js, cho BTC, quản lý cả giải đấu lẫn vé/shop/nội dung),
**App người hâm mộ** và **tablet chấm điểm** cho trọng tài, giám định. BTC và App người hâm mộ
đi vào hệ thống qua **nginx** rồi **API Gateway**. Tablet chấm điểm chỉ nói chuyện với **laptop sân**
trong mạng LAN; laptop sân là bên đi qua nginx và API Gateway (kênh V).

Giải đấu Jujitsu chỉ có **một loại** (tương đương TTTTC bên MMA), không có giải PRO thương mại.

## Sơ đồ tổng thể

Đây là sơ đồ container của kiến trúc mục tiêu (Hình 2 của báo cáo giữa kì). Không vẽ ranh giới máy chủ:
số máy là quyết định triển khai (xem [07](07-trien-khai-docker.md)), không phải thiết kế kiến trúc.

```mermaid
flowchart TB
  subgraph USERS["1. Người dùng"]
    BTC["BTC<br/>trình duyệt"]
    APP["App người hâm mộ"]
    REF["Trọng tài, giám định<br/>dùng tablet"]
  end

  NG["2. nginx + certbot<br/>app. và api.<br/>HTTPS, cache 5 s, limit_req"]

  subgraph APPL["3. Lớp ứng dụng"]
    WEB["Web quản trị<br/>Next.js"]
    GW["API Gateway x2<br/>JWT, token thiết bị, rate limit<br/>timeout 10 s, proxy HTTP/WS"]
    ID["identity x2"]
    CP["competition x2"]
    CM["commerce x2"]
    SW["scoring · writer x1"]
    SL["scoring · live x3<br/>Socket.IO"]
    MQ[["RabbitMQ"]]
  end

  subgraph DATA["4. Lớp dữ liệu (mỗi service một kho riêng)"]
    subgraph PGC["PostgreSQL, 1 container, 3 user"]
      IDDB[("identity_db")]
      CPDB[("competition_db")]
      CMDB[("commerce_db")]
    end
    subgraph MGC["MongoDB, 1 container, 2 user"]
      SCDB[("scoring_db")]
      CCDB[("competition_content_db")]
    end
    RS[("redis-scoring")]
    RC[("redis-commerce")]
    RCP[("redis-competition<br/>dự phòng")]
  end

  subgraph VENUE["5. Tại sân (LAN)"]
    TAB["Tablet chấm điểm"]
    RT["Router sân<br/>không có Internet"]
    LP["Laptop sân<br/>scoring · venue"]
    RV[("redis-venue")]
  end

  subgraph EXT["6. Hệ thống ngoài"]
    SP["SePay"]
    GCS["Cloud Storage"]
  end

  BTC -- "HTTPS" --> NG
  APP -- "HTTPS, WebSocket" --> NG
  REF --> TAB
  NG -- "app." --> WEB
  NG -- "api." --> GW
  GW --> ID
  GW --> CP
  GW --> CM
  GW --> SW
  GW --> SL

  SW -- "S1 · TCP · 3 s" --> CP
  CM -- "S2 · TCP · 3 s" --> CP
  SW -- "E1 match.finished" --> MQ
  MQ -- "E1" --> CP
  CP -- "E2 matchday.changed" --> MQ
  MQ -- "E2" --> CM

  SP -- "W1 · IPN" --> NG
  CM -- "P · HTTPS · 5 s" --> SP

  TAB -- "HTTP, WebSocket" --> RT
  RT --- LP
  LP --- RV
  LP -- "V · HTTPS · 5 s" --> NG

  ID --- IDDB
  CP --- CPDB
  CP --- CCDB
  CM --- CMDB
  CM --- RC
  CP -.- RCP
  SW --- SCDB
  SW --- RS
  SL --- RS

  PGC -- "B · hằng ngày" --> GCS
  MGC -- "B · hằng ngày" --> GCS
```

Ghi chú sơ đồ:

- Một container PostgreSQL chứa **3 database tách biệt, mỗi database một user riêng**; một container
  MongoDB chứa **2 database, mỗi user chỉ có `readWrite` trên database của mình**. Không user nào có
  quyền trên database của service khác. `redis-competition` là kho dự phòng, chưa có dữ liệu (nét đứt).
- `S1` (S1a `match.start`, S1b `match.abort`) và `S2` (`matchday.get`) là lời gọi đồng bộ (bên gọi chờ
  trả lời); `E1`, `E2` là event bất đồng bộ qua RabbitMQ.
- `W1` là IPN của SePay: SePay → nginx → API Gateway → commerce, đường công khai
  `POST /api/commerce/payments/sepay/ipn`. Gateway chỉ chuyển nguyên vẹn (không nghiệp vụ);
  `commerce` tự kiểm header `X-Secret-Key`.
- `V` đi **laptop sân → nginx (`api.`) → API Gateway → scoring writer**. Gateway kiểm token thiết bị và
  giới hạn tần suất; không có đường nginx → writer trực tiếp. Laptop không gọi S1 thẳng vào
  `competition`; S1 đang nợ đi theo V, writer gọi S1.
- `P` (commerce gọi SePay), `V` và `B` (sao lưu lên Cloud Storage) là **ký hiệu mô tả**, không phải
  hợp đồng giữa các service.
- Video trực tiếp dùng player YouTube nhúng trong app, không đi qua hệ thống nên không vẽ.

## Bốn service và lý do tách

| Service | Bounded context | Người dùng chính | Tải và mức chịu lỗi | Lý do đứng riêng |
|---|---|---|---|---|
| `identity` | Tài khoản và quyền | Mọi người dùng có đăng nhập | Thấp; sập thì chỉ không đăng nhập mới được | Tài khoản dùng chung cho B2B và B2C. Tách ra để `competition` và `commerce` không phụ thuộc nhau qua bảng user |
| `competition` | Tổ chức giải đấu | BTC, nhân viên, CLB (qua BTC) | Rải rác trong nhiều tuần; chậm được | Dữ liệu quan hệ chặt (VĐV – CLB – hạng mục – đăng ký – sơ đồ) và thay đổi cùng nhau |
| `scoring` | Thi đấu trực tiếp | Trọng tài (cổng Trọng tài, bấm theo hiệu lệnh trọng tài chính), giám định, khán giả xem điểm | Dồn vào lúc thi đấu, mỗi giây nhiều thao tác; **mất điểm là không chấp nhận được** | Một mã nguồn, **ba vai trò**: `writer` (nhận thao tác qua V, bỏ trùng, ghi MongoDB, chốt trận, phát E1, gọi S1), `live` (Socket.IO phát điểm qua Redis pub/sub, không ghi dữ liệu) và `venue` (chạy trên laptop sân cùng `redis-venue`, phục vụ cổng Trọng tài qua LAN). Cần nhanh (Redis), realtime (WebSocket) và phải **tiếp tục chấm điểm khi Internet tại sân rớt** (laptop giữ hàng nợ, gửi lại sau); cũng phải chạy tiếp khi `commerce` hay `competition` gặp sự cố |
| `commerce` | Bán vé, shop, thanh toán | Fan, BTC (báo cáo doanh thu) | Dồn vào lúc mở bán; **mất tiền hoặc bán trùng ghế là không chấp nhận được** | Liên quan tiền: transaction, chống trùng, đối soát, saga với SePay (đối soát mỗi 15 phút qua API SePay, nhánh `PAID_LATE`) |

### Vì sao không chia nhiều hơn

- **Đăng ký, cân, bốc thăm** không tách: cùng đọc và ghi một bộ dữ liệu; tách ra phải gọi chéo liên tục.
- **Nội dung** (bài viết, video, banner) không tách: luôn gắn với giải, VĐV, trận; cùng người quản lý;
  nằm trong module `content` của `competition`, tách ra được khi cần.
- **Thông báo, upload file** không tách thành service: chưa có nhu cầu đủ lớn; mỗi service tự lo phần của mình.
- **`writer`, `live`, `venue`** không phải ba service: cùng mã nguồn, cùng dữ liệu, không có luật nghiệp vụ
  mới và không sinh hợp đồng mới; chỉ là ba vai trò triển khai của `scoring`.

### Vì sao không chia ít hơn

- Gộp `scoring` vào `competition`: một báo cáo nặng của BTC có thể làm chậm bàn chấm điểm đang thi đấu.
- Gộp `commerce` vào `competition`: lỗi thanh toán kéo cả phần tổ chức giải xuống theo; trộn B2C với B2B.

## Ba kiểu giao tiếp

Giữa các service có ba kiểu:

| Kiểu | Dùng cho | Công nghệ |
|---|---|---|
| Gọi đồng bộ, cần chờ trả lời | `S1`, `S2` | NestJS TCP transport (`@nestjs/microservices`), timeout 3 giây mỗi lượt |
| Sự kiện, không cần chờ | `E1`, `E2` | RabbitMQ, queue durable, xác nhận thủ công |
| Webhook từ hệ thống ngoài | `W1` | HTTP; SePay → nginx → API Gateway → `commerce`, chờ HTTP 200 |

Client (Web quản trị, App người hâm mộ) dùng **HTTP REST và WebSocket qua nginx và API Gateway**;
tablet chấm điểm dùng HTTP và WebSocket tới laptop sân trong LAN.

`V` (laptop sân → nginx → API Gateway → `scoring writer`, HTTPS) là kênh đồng bộ **nội bộ của scoring**:
cả hai đầu đều là `scoring` nên không phải hợp đồng giữa hai service. `P` (gọi SePay) và `B` (sao lưu)
cũng chỉ là ký hiệu mô tả.

Chi tiết từng lời gọi: [03-giao-tiep-giua-service.md](03-giao-tiep-giua-service.md).

## Nguyên tắc thiết kế bắt buộc

1. **Mỗi service chỉ đọc và ghi database của chính nó.** Cần dữ liệu của service khác thì gọi
   lời gọi đã khai báo hoặc nghe event, rồi lưu bản sao những trường cần thiết.
2. **Gateway không chứa nghiệp vụ.** Chỉ định tuyến và áp chính sách (kiểm JWT, kiểm token thiết bị
   cho V, giới hạn tần suất, timeout 10 giây, proxy HTTP/WebSocket). Không kiểm tra quyền chi tiết,
   không ghép dữ liệu, không cache, không biến đổi request ngoài việc bỏ tiền tố đường dẫn.
3. **Mọi lời gọi ra ngoài service đều có timeout**, kể cả gọi sang SePay (P: 5 giây). Timeout của
   S1 và S2 là 3 giây **mỗi lượt**; tổng thời gian gồm cả thử lại phải nhỏ hơn hạn của tầng gọi nó.
4. **Mọi bên nhận event phải xử lý trùng được** (cùng một event đến hai lần không làm sai dữ liệu).
   Webhook W1 cũng vậy: mỗi mã giao dịch SePay chỉ ghi một lần.
5. **Danh sách lời gọi giữa service là danh sách đóng**: S1a, S1b, S2, E1, E2, W1. Thêm lời gọi phải
   cập nhật tài liệu trước. P, V, B là ký hiệu mô tả, không nằm trong danh sách này.
6. **Chỉ thử lại ở một tầng.** Gateway không thử lại; tầng service gọi mới thử lại, và chỉ khi lời gọi
   an toàn để gọi lại: S2 tối đa 2 lần thử lại (3 lượt), P tối đa 2 lần và chỉ với thao tác idempotent,
   S1 không thử lại đồng bộ (laptop gửi lại cùng `openId`). Không thử lại 4xx. Nếu 5 tầng cùng thử lại
   3 lần thì kho dữ liệu chịu 3^5 = 243 lần tải.
7. **Phân biệt lỗi nghiệp vụ với lỗi hạ tầng.** Vi phạm nghiệp vụ trả **4xx** kèm mã lỗi và không
   thử lại; dependency không sẵn sàng, từ chối kết nối hoặc circuit breaker đang mở trả **503**;
   chờ quá hạn trả **504**.
8. **Mỗi service có `GET /health`**: trả 200 khi sẵn sàng, 503 khi một phụ thuộc bắt buộc của vai trò
   đó không dùng được.
