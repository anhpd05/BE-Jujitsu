# 00 — Yêu cầu đồ án và đối chiếu thiết kế

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Nguồn yêu cầu: đề bài bài tập lớn (`Docs/bai-tap-lon-yeu-cau-gui-sinh-vien_1.docx`); slide buổi 7 PTIT, mục 18 "Liên hệ đồ án cuối kỳ và tổng kết" giữ làm tham khảo.

> Số service nghiệp vụ tối thiểu theo quy mô nhóm: **nhóm 5 người là 4 service, không tính API Gateway**; có API Gateway, có containerize.
> Nguyên tắc: **smart endpoints, dumb pipes** — nghiệp vụ nằm ở service, Gateway chỉ chuyển tiếp.

## Bảng đối chiếu

| # | Yêu cầu của thầy | Thiết kế ViJJ đáp ứng thế nào | Chi tiết |
|---|---|---|---|
| R1 | Số service theo quy mô nhóm (nhóm 5 người: 4, không tính API Gateway), chia theo **bounded context**; báo cáo nêu **vì sao** chia như vậy | 4 service: `identity`, `competition`, `scoring`, `commerce`. Mỗi service ứng với một nhóm người dùng, một kiểu tải và một mức chịu lỗi khác nhau. `scoring` là một mã nguồn, một image, chạy ba vai trò (writer, live, venue), không phải service thứ năm | [01](01-tong-quan-kien-truc.md) |
| R2 | Có API Gateway | `gateway`: điểm vào duy nhất của API; nginx (HTTPS, cache 5 s, `limit_req`) đứng trước. Web quản trị gọi API qua `api.` → `gateway` | [01](01-tong-quan-kien-truc.md), [03](03-giao-tiep-giua-service.md) |
| R3 | Containerize | Mỗi service, `gateway` và Web quản trị một Dockerfile. Bản bảo vệ trên **1 VPS**: `docker compose up -d` chạy nginx + certbot, Web quản trị, backend, kho dữ liệu, mỗi service 1 bản (image kéo từ Artifact Registry). Laptop sân: `docker compose up scoring-venue redis-venue`. **Chế độ một máy** (dự phòng, `COMPOSE_PROFILES=venue`): `docker compose up` chạy toàn hệ thống kể cả venue trên một laptop của nhóm | [07](07-trien-khai-docker.md) |
| R4 | **Dữ liệu riêng**: mỗi service một cơ sở dữ liệu (ít nhất schema riêng), không truy vấn chéo, không thành distributed monolith | Postgres: 3 database và 3 user riêng. Mongo: 2 database (`scoring_db`, `competition_content_db`) và 2 user, mỗi user chỉ `readWrite` trên database của mình. Redis: 2 container ở backend (`redis-scoring`, `redis-commerce`) và `redis-venue` trên laptop sân. Tham chiếu chéo chỉ lưu ID kèm bản sao vài trường | [02](02-du-lieu-tung-service.md), [07](07-trien-khai-docker.md) |
| R5 | **API Gateway chỉ định tuyến**, không chứa nghiệp vụ | Gateway chỉ: kiểm tra chữ ký JWT (và token thiết bị cho kênh V của laptop sân), proxy HTTP/WebSocket, giới hạn tần suất, timeout 10 giây. Không kiểm tra quyền nghiệp vụ, không ghép dữ liệu, không cache. IPN SePay chỉ được chuyển tiếp nguyên vẹn tới `commerce`, gateway không xử lý | [03](03-giao-tiep-giua-service.md), [05](05-xac-thuc-phan-quyen.md) |
| R6 | **Luồng nhiều bước** phải có Saga hoặc hoàn tác | 5 luồng nhiều bước đều có bước hoàn tác hoặc cách xử lý khi lỗi: (1) mua vé, (2) đặt hàng shop, (3) BTC hủy hoặc đổi lịch ngày thi đấu, (4) mở trận, (5) chốt kết quả trận (outbox). Bằng chứng chính: mở trận (scoring → competition, S1b hoàn tác, trạng thái chờ hủy); bổ sung: hủy ngày thi đấu (REFUND_PENDING) và mua vé (`PENDING_PAYMENT`, `PAID_LATE`) | [04](04-saga-va-hoan-tac.md) |
| R7 | **Lời gọi liên service luôn có timeout** | TCP 3 giây mỗi lượt (S1, S2); S2 có hạn tổng 8 giây; một yêu cầu V từ laptop sân có ngân sách đồng bộ chung 4 giây và mỗi lần gửi V chờ 5 giây; gateway → service 10 giây; SePay (P) 5 giây; xác nhận publish RabbitMQ 5 giây. Chỉ retry ở một tầng | [03](03-giao-tiep-giua-service.md) |
| R8 | Trang "kiến trúc" trong báo cáo: sơ đồ service, dữ liệu mỗi service sở hữu, luồng gọi chính, **hai vướng mắc phân tán** và mô hình đối phó | Có đủ 4 phần, xem mục "Nội dung trang kiến trúc" bên dưới | Mục dưới |

## Nội dung trang kiến trúc trong báo cáo

| Phần bắt buộc | Lấy từ |
|---|---|
| Sơ đồ service | [01 — Sơ đồ tổng thể](01-tong-quan-kien-truc.md#sơ-đồ-tổng-thể) |
| Dữ liệu mỗi service sở hữu | [02 — Bảng sở hữu dữ liệu](02-du-lieu-tung-service.md#bảng-sở-hữu-dữ-liệu) |
| Luồng gọi chính | [03 — Ba luồng chính](03-giao-tiep-giua-service.md#ba-luồng-chính) |
| Hai vướng mắc phân tán + mô hình | Bảng dưới đây |

### Hai vướng mắc phân tán đã chọn

| # | Vướng mắc | Mô hình đối phó | Cách chứng minh khi demo |
|---|---|---|---|
| V1 | **Giao dịch nhiều bước qua hệ thống ngoài.** Mua vé gồm giữ chỗ → thanh toán SePay → cấp vé. Thông báo thanh toán (IPN) có thể đến trùng, đến trễ hoặc không đến; không có transaction nào bao trọn cả ba bước | **Saga điều phối** trong `commerce` với bước bù trừ (nhả chỗ, hủy đơn); **idempotency** theo `transaction.id` của SePay (UNIQUE); giữ chỗ có **TTL** 10 phút (bản có thẩm quyền ở `commerce_db`, Redis chỉ chặn sớm); **đối soát** mỗi 15 phút bằng API SePay, quét cả đơn CANCELLED; nhánh **`PAID_LATE`** cho IPN đến muộn sau khi đơn đã hủy | Gửi cùng một IPN hai lần thì chỉ một vé được cấp. Chờ quá 10 phút thì chỗ được nhả. Gửi IPN muộn thì đơn vào nhánh `PAID_LATE` |
| V2 | **Ghi DB xong nhưng sập trước khi gửi event, hoặc event đến trùng** | **Outbox**: cờ `resultPublished` trên document Mongo của scoring writer (có job gửi lại mỗi 10 giây) cho E1; **bảng outbox trong `competition_db`** (relay chỉ đánh dấu đã gửi sau khi broker xác nhận) cho E2. **Consumer idempotent** theo `resultVersion` (E1) và `messageId` UNIQUE cùng version của ngày (E2) | Tắt container `competition`, scoring writer vẫn chốt được trận. Bật lại thì sơ đồ thi đấu tự cập nhật |

## Những điều hội đồng có thể hỏi và câu trả lời đã chuẩn bị

Đối chiếu với Phụ lục C của báo cáo giữa kì.

| Câu hỏi | Trả lời ngắn |
|---|---|
| Vì sao 4 service mà không phải 2–3? | `identity` phục vụ cả B2B (BTC, nhân viên) lẫn B2C (fan). Gộp vào `competition` thì `commerce` phải phụ thuộc `competition` chỉ để biết người mua là ai |
| Vì sao không tách đăng ký, cân, bốc thăm thành service riêng? | Ba việc này cùng đọc và ghi bộ dữ liệu VĐV – hạng mục – đăng ký. Tách ra thì phải gọi chéo liên tục, thành distributed monolith |
| Vì sao nội dung (bài viết, video) nằm trong `competition`? | Nội dung luôn gắn với giải, VĐV, trận; cùng người quản lý; không có nhu cầu scale riêng. Nội dung lưu ở MongoDB `competition_content_db` do chính `competition` sở hữu. Đặt trong module riêng nên tách ra được khi cần |
| Gateway kiểm tra JWT có phải là nghiệp vụ không? | Không. Đó là kiểm tra kỹ thuật dùng chung (token có hợp lệ không). Quyết định "ai được làm gì" nằm trong từng service |
| `identity` sập thì sao? | Chỉ đăng nhập và làm mới token lỗi. Token còn hạn (tối đa 15 phút) vẫn chạy, vì các service tự kiểm tra token bằng public key, không gọi `identity` |
| Scoring live có phải service thứ năm không? | Không. Cùng mã nguồn scoring, cùng dữ liệu, không có luật nghiệp vụ mới; chỉ là vai trò triển khai, cùng với writer và venue |
| SePay gửi IPN vào đâu, có cần đường hầm (tunnel) không? | Gửi thẳng `https://api.<tên miền>/api/commerce/payments/sepay/ipn` của VPS (IP tĩnh, HTTPS), nên không cần đường hầm. Chỉ khi chạy dự phòng một máy trên máy của nhóm mới dùng script giả lập IPN, và ghi rõ đó không phải IPN sandbox thật |
| SePay không gửi lại IPN thì sao? | Thiết kế không phụ thuộc gửi lại: đối soát mỗi 15 phút bằng API SePay và nhánh `PAID_LATE` |
| Hoàn tiền thế nào? | Thẻ: void trước quyết toán. Chuyển khoản: hoàn thủ công qua BTC (`REFUND_MANUAL`, có duyệt, chứng từ). Đây là hạn chế đã ghi |
| Vì sao bản bảo vệ chạy trên VPS mà không chạy trên máy của nhóm? | Để trình diễn đúng kiến trúc vận hành: cùng nginx + certbot, IP tĩnh và tên miền, chỉ khác mỗi service 1 bản trên 1 VPS. SePay gửi IPN thật thẳng vào `api.`, không cần đường hầm. Đề bài yêu cầu chạy được trên máy của nhóm, nên cùng compose cũng chạy trên laptop của nhóm bằng một lệnh (chế độ một máy) |
| Vì sao cần laptop sân? | Để chấm điểm không dừng khi Internet tại nhà thi đấu rớt. Laptop giữ hàng nợ, mở trận tạm ("mở tạm, báo sau"), gửi lại mỗi 8 giây, ack theo số thứ tự nên không mất điểm. Laptop không gọi S1 thẳng vào `competition`; S1 nợ đi qua kênh V lên writer |
| Scoring có phải điểm nghẽn vì chỉ chạy một bản không? | Writer 1 bản vì tải chỉ 16 thao tác/s và laptop sân giữ hàng nợ khi writer hỏng, nên không mất điểm. Phần tải lớn (phát điểm cho khán giả) do scoring live chạy 3 bản (bản bảo vệ: mỗi service 1 bản) |
| Vì sao N+1 mà không N+2? | N+2 của Google để chịu một bản đang cập nhật trùng một bản hỏng. ViJJ cấm deploy trong giờ thi đấu và giờ mở bán vé, nên chỉ cần chịu một bản hỏng. Với N = 1, N+2 thừa 200% |
| Hai VPS có phải tính sẵn sàng cao không? | Không. Tách ứng dụng khỏi dữ liệu để phân bổ tài nguyên; mỗi tầng vẫn chỉ một máy (RTO 30–60 phút, giả định cần diễn tập). Tách máy không đổi mã nghiệp vụ |
| Điểm chấm có thể mất không? | Hàng nợ nằm ở laptop sân đến khi writer ack. Trước khi duyệt hiệp, writer đối chiếu số thứ tự thao tác từng ghế; chỉ sau khi checkpoint hiệp ghi MongoDB `w:majority` laptop mới xóa dữ liệu hiệp |
