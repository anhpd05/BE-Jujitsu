# Độ tin cậy và xử lý lỗi

> Số liệu mục 3 đo trên **VPS production** ngày 21/12/2026 bằng `docker stop` / `docker pause` thật (xem "Môi trường đo" ở
> mục 2). Bộ đo: [scripts/fault-k6/README.md](../scripts/fault-k6/README.md).
>
> Bài đo này bổ sung cho [thu-nghiem-loi.md](thu-nghiem-loi.md): bài đó đo luồng **mở trận** trên Docker thật, so sánh
> **tắt/bật circuit breaker**; bài này đo thêm đường **đọc công khai qua gateway** và so sánh **có/không có** lớp xử lý.

## 1. Các lớp xử lý lỗi trong hệ thống

Khi một service không trả lời, mỗi lớp dưới đây chặn lỗi ở một chỗ, để người dùng nhận một câu trả lời rõ ràng trong thời
gian có hạn thay vì chờ mãi.

| Lớp                                        | Giới hạn                                                                                                                                                      | Khi service đích không trả lời                                                                                                                                                                 | Nơi cài đặt                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| FE (axios)                                 | 10 giây mỗi request                                                                                                                                           | Báo lỗi timeout cho người dùng                                                                                                                                                                 | `BaseWeb-Jujitsu/src/lib/http/custom.axios.ts` (`REQUEST_TIMEOUT_MS`)                      |
| Gateway (proxy)                            | 10 giây tới khi service trả header, cùng mốc với FE                                                                                                           | Service từ chối kết nối → **503** `SERVICE_UNAVAILABLE`; quá giờ → **504** `GATEWAY_TIMEOUT`; thân JSON có `code`, `requestId`, `service`                                                      | `apps/gateway/src/features/proxy/proxy.ts`, `common/constants.ts` (`PROXY_TIMEOUT_MS`)     |
| Scoring → competition, S1 (TCP)            | 3 giây                                                                                                                                                        | Quá giờ → **504** `COMPETITION_TIMEOUT`; lỗi khác → **503** `COMPETITION_UNAVAILABLE`; lệch hợp đồng → 502; lỗi nghiệp vụ giữ nguyên mã 4xx                                                    | `apps/scoring/src/features/matches/competition.client.ts` (`S1_TIMEOUT_MS`, `toHttpError`) |
| Scoring → competition, S1: circuit breaker | 5 lỗi 503/504 liên tiếp → mở mạch 10 giây                                                                                                                     | Mạch mở → trả ngay **503** `COMPETITION_CIRCUIT_OPEN`, không gọi competition; hết 10 giây cho lượt thử, thành công thì đóng mạch. Tắt được bằng `S1_CIRCUIT_BREAKER=false` (chỉ để đo so sánh) | `apps/scoring/src/common/circuit-breaker.ts`, `competition.client.ts`                      |
| Scoring → competition, E1 (RabbitMQ)       | 5 giây chờ broker xác nhận                                                                                                                                    | **503** `BROKER_UNAVAILABLE`; laptop sân gửi lại, competition bỏ qua tin trùng                                                                                                                 | cùng file (`E1_CONFIRM_TIMEOUT_MS`)                                                        |
| Docker                                     | Healthcheck 15 giây một lần (gateway, identity, commerce, scoring, scoring-venue; competition chưa khai healthcheck trong compose); `restart: unless-stopped` | Container thoát thì được bật lại; `scoring-venue` chờ `scoring` khỏe mới chạy                                                                                                                  | `docker-compose.apps.yml`                                                                  |

Ba điểm cần đọc đúng:

- Gateway **không** retry và **không** có circuit breaker: chỉ có timeout 10 giây và lỗi có cấu trúc. Circuit breaker chỉ nằm
  ở đường S1 của scoring.

- Lỗi do gateway hoặc service tạo ra luôn cùng một dạng `{ statusCode, code, message, requestId, service }`
  (`libs/contracts` `IErrorBody`), nên FE rẽ nhánh theo `code` và người dùng báo `requestId` để dò log.
- Các lệnh ghi từ laptop sân đều gửi lại an toàn (xem `apps/scoring/src/features/matches/context.md`), nên 503/504 ở E1 và S1
  được thiết kế để sân gửi lại, không phải mất dữ liệu.

## 2. Phương pháp thử

**Lỗi gây ra.** Trên VPS, dừng service `competition` bằng hai cách:

- `docker stop`: tiến trình thoát, container rời mạng Docker. Đây là lỗi "sập hẳn".
- `docker pause`: tiến trình bị đóng băng, kết nối TCP vẫn nhận nhưng không ai trả lời. Đây là lỗi "treo", loại khó xử lý
  nhất vì không có lỗi nào để bắt, chỉ có thời gian trôi.

Mỗi lượt kéo dài 30 giây lỗi, giữa hai khoảng 30 giây hoạt động bình thường.

**Hai đường gọi, mỗi đường hai chế độ.**

| Đường                                                     | "Trước": gọi thẳng, bỏ qua lớp xử lý                   | "Sau": qua lớp xử lý                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| HTTP đọc công khai (`GET /api/competition/public/events`) | tới competition cổng 3002                              | qua gateway cổng 3000                                                                 |
| S1 (`day-package.get`, chỉ đọc)                           | TCP thẳng tới competition cổng 4002, không `timeout()` | qua scoring (`GET /api/scoring/venue/day-package`): `timeout(3000)` + circuit breaker |

**Tải và cách đo.**

- Tải mở 5 request/giây (`constant-arrival-rate` của k6): request gửi đều dù request trước chưa xong. Tải đóng sẽ làm cột
  "trước" trông tốt hơn thực tế vì VU treo thì ngừng gửi.
- Thời gian đo bằng `Date.now()` ở hai đầu mỗi request; k6 `http_req_duration` không tính DNS và thời gian nối.
- Chỉ tính request gửi từ lúc bắt đầu lỗi tới 10 giây trước lúc khôi phục (10 giây là timeout của gateway).
- Mỗi ô (lỗi × đường × chế độ) chạy 3 lần, báo trung vị. Tổng 24 lượt.
- Khôi phục chỉ được coi là xong khi HTTP, TCP 4002 và consumer RabbitMQ của competition đều sẵn sàng.

Năm chỉ số: % request có kết quả trước lúc khôi phục; thời gian chờ p50/p95; số request còn treo lúc khôi phục; % lỗi có
thân JSON rõ ràng so với lỗi thô; thời gian từ khôi phục tới request mới đầu tiên thành công. Định nghĩa chi tiết ở
[README bộ đo](../scripts/fault-k6/README.md).

**Môi trường đo.** VPS production (Coolify), ngày 21/12/2026, 11:19–12:10, giờ ít người dùng:

- k6 1.0.0 chạy trong container nối vào mạng Docker của resource Coolify, gọi thẳng tên service (`competition:3002`,
  `competition:4002`, `gateway:3000`, `scoring:3005`), nên số đo không lẫn độ trễ Internet.
- Gateway, scoring (bản có circuit breaker, bật mặc định) và competition là các image đang chạy production.
- Cột "trước" của S1 dùng `s1-probe.mjs`, chạy trong container tạm dựng từ image scoring.
- S1 gọi `day-package.get` cho một giải đã kết thúc (chỉ đọc, không đổi dữ liệu).
- Lỗi do `run.sh` gây ra bằng `docker stop` / `docker pause` trên container competition thật, nên thời gian khởi động thật của
  competition (7–12 giây tới khi health gate đạt) nằm trong số đo.

Trước đó bộ đo được thử bằng một bản mô phỏng cục bộ (`scripts/fault-k6/local-sim/`, competition giả, không Docker). Kết quả
cục bộ khớp với VPS ở mọi ô trừ "stop, gọi thẳng HTTP" (xem mục 4, ý 3).

## 3. Kết quả

Trung vị của 3 lượt mỗi ô; cửa sổ tính từ lúc bắt đầu lỗi tới 10 giây trước lúc khôi phục (100 request mỗi lượt). Cả 24 lượt
hoàn tất, `analyze.mjs` không đưa ra cảnh báo nào (trước lỗi 100% request thành công, số request gửi đúng 5/giây). Trong cửa
sổ lỗi không ô nào có request thành công (2xx = 0%).

### Competition bị pause (treo)

| Chỉ số                                  | HTTP – trước (gọi thẳng) | HTTP – sau (qua gateway) | S1 – trước (TCP thẳng) | S1 – sau (scoring + breaker) |
| --------------------------------------- | -----------------------: | -----------------------: | ---------------------: | ---------------------------: |
| Còn treo lúc khôi phục                  |       100% (100 request) |                       0% |     100% (100 request) |                           0% |
| Có kết quả trước lúc khôi phục          |                       0% |                     100% |                     0% |                         100% |
| Lỗi có thân JSON (có `code`)            |                       0% |                     100% |                     0% |                         100% |
| Thời gian chờ kết quả, p50              |                   20,3 s |                     10 s |                   24 s |                     **3 ms** |
| Thời gian chờ kết quả, p95              |                   29,1 s |                     10 s |                 32,9 s |                          3 s |
| Từ khôi phục tới request mới thành công |                   950 ms |                   766 ms |                  4,3 s |                          3 s |
| Thành công trong 30 s sau khi khỏe lại  |                     100% |                     100% |                   100% |                         100% |

### Competition bị stop (sập hẳn)

| Chỉ số                                  | HTTP – trước (gọi thẳng) | HTTP – sau (qua gateway) | S1 – trước (TCP thẳng) | S1 – sau (scoring + breaker) |
| --------------------------------------- | -----------------------: | -----------------------: | ---------------------: | ---------------------------: |
| Còn treo lúc khôi phục                  |   **100% (100 request)** |                       0% |                     0% |                           0% |
| Có kết quả trước lúc khôi phục          |                       0% |                     100% |                   100% |                         100% |
| Lỗi có thân JSON (có `code`)            |                       0% |                     100% |                     0% |                         100% |
| Lỗi thô (lỗi mạng)                      |      (treo, xem mục 4.3) |                       0% |                   100% |                           0% |
| Thời gian chờ kết quả, p50 / p95        |                30 / 30 s |               18 / 28 ms |             16 / 23 ms |                     2 / 4 ms |
| Từ khôi phục tới request mới thành công |                    3,2 s |                    3,5 s |                  3,5 s |                       11,4 s |
| Thành công trong 30 s sau khi khỏe lại  |                     100% |                     100% |                   100% |                          96% |

Bảng đầy đủ do `analyze.mjs` sinh ra. Dữ liệu thô của từng lượt giữ nội bộ.

## 4. Phân tích và kết luận

1. **Khi competition treo, lớp xử lý đặt trần cho thời gian chờ.** Gọi thẳng thì cả 100 request trong cửa sổ đều treo cho tới
   lúc competition chạy lại (HTTP p50 20,3 s / p95 29,1 s; S1 p50 24 s / p95 32,9 s, tức bằng thời gian lỗi còn lại cộng thời
   gian khởi động, không có giới hạn). Qua gateway mọi request nhận 504 `GATEWAY_TIMEOUT` đúng 10 giây; mốc này bằng timeout
   10 giây của FE, nên FE không phải tự cắt.
2. **Circuit breaker rút thời gian chờ ở S1 từ 3 giây xuống gần 0.** Chỉ có timeout thì mỗi lệnh S1 chờ đủ 3 giây. Có breaker,
   sau 5 lỗi liên tiếp mạch mở, phần lớn lệnh bị từ chối ngay (p50 = 3 ms) bằng 503 `COMPETITION_CIRCUIT_OPEN`. p95 vẫn 3 giây
   vì cứ hết 10 giây mạch lại cho lượt thử đi qua và lượt đó chờ đủ timeout. Kết quả khớp với [thu-nghiem-loi.md](thu-nghiem-loi.md)
   (p50 16 ms khi treo, đo qua gateway trên Docker).
3. **Trên mạng Docker thật, "sập" cũng làm người gọi thẳng bị treo.** Ở bản mô phỏng cục bộ, competition sập thì gọi thẳng bị
   từ chối ngay (`ECONNREFUSED`, vài ms). Trên VPS thì khác: `docker stop` làm container rời mạng, địa chỉ IP cũ không còn ai
   trả lời, nên request HTTP gọi thẳng **treo cả 100/100** tới lúc khôi phục (p50 30 s). Khi container có IP trở lại, các
   request này kết thúc bằng lỗi mạng thô: ở lượt 1, k6 ghi 55 lỗi hết giờ chờ kết nối (mã 1211) và 75 lỗi bị từ chối kết nối
   (mã 1212, container đã có mạng nhưng app chưa mở cổng). Qua gateway, cùng lúc đó mọi request nhận **503 có `code` sau 18 ms**,
   vì gateway hỏi lại tên `competition` cho mỗi kết nối và biết ngay service không còn. Ở S1, client TCP của Nest mất kết nối
   đang mở nên báo lỗi ngay (16 ms), nhưng là lỗi thô; qua scoring thì 100% là JSON có `code` trong 2–4 ms. Vậy lớp xử lý không
   chỉ "đặt tên" cho lỗi: với lỗi sập trên hạ tầng thật, nó còn là thứ biến 30 giây treo thành câu trả lời trong vài chục ms.
4. **Đánh đổi của breaker: hồi phục chậm hơn.** Các ô không có breaker có request mới thành công sau 0,8–4,3 s kể từ lúc khôi
   phục (gồm thời gian khởi động thật của competition). Ô có breaker mất 3 s (pause) và 11,4 s (stop), và khi stop 4% request
   trong 30 giây sau khi khỏe lại vẫn bị từ chối: mạch đã mở thì phải chờ hết kỳ 10 giây mới thử lại. Laptop sân gửi lại khi nhận
   503 nên không mất lệnh, chỉ chậm tối đa khoảng 10 giây.
