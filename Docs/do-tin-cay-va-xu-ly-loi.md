# Độ tin cậy và xử lý lỗi

> **BẢN NHÁP.** Số liệu mục 3 đo **cục bộ** (xem "Môi trường đo" ở mục 2), chưa phải số đo trên VPS bằng `docker stop/pause`.
> Khi có số VPS ([scripts/fault-k6/README.md](../scripts/fault-k6/README.md)) thì thay bảng ở mục 3.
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

- `docker stop`: tiến trình thoát, cổng từ chối kết nối. Đây là lỗi "sập hẳn".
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

**Môi trường đo (đợt đo đã có số).** Chạy trên một máy Windows, qua cổng loopback, không dùng Docker:

- Gateway là bản build thật (`apps/gateway/dist/main.js`, `PROXY_TIMEOUT_MS = 10 s`).
- Phía scoring dùng `CompetitionClient` thật, bản có circuit breaker (bật mặc định như trên VPS), gọi trực tiếp, không qua tầng HTTP
  của scoring và không có Mongo. Ô "S1 – sau" được đo lại sau khi breaker vào `main` (6 lượt); ba ô còn lại không đi qua breaker nên
  giữ số của đợt đầu. Status và `code` ghi nhận lấy từ `HttpException` mà bộ lọc lỗi sẽ đưa vào thân JSON.
- Cột "trước" của S1 dùng đúng `s1-probe.mjs`.
- Competition được thay bằng server giả: _stop_ = đóng cổng (từ chối kết nối), _pause_ = vẫn nhận kết nối nhưng giữ request, tới
  lúc _unpause_ mới trả lời. Người gọi thấy giống `docker pause`.
- Tải do một tiến trình Node tạo ra, cùng định dạng ghi nhận và cùng `analyze.mjs`. Không dùng k6 cho đợt này.
- Thông số đúng plan: 5 request/giây, 30 giây bình thường, 30 giây lỗi, 30 giây sau khôi phục, mỗi ô 3 lần, tổng 24 lượt.
- Server giả bật lại tức thì, nên thời gian khởi động của competition (vài giây tới chục giây trên VPS) chưa có trong số đo.

Mã bộ mô phỏng: `scripts/fault-k6/local-sim/`.

## 3. Kết quả

Trung vị của 3 lượt mỗi ô; cửa sổ tính từ lúc bắt đầu lỗi tới 10 giây trước lúc khôi phục (khoảng 98 request mỗi lượt).
Cả 24 lượt hoàn tất, `analyze.mjs` không đưa ra cảnh báo nào (trước lỗi 100% request thành công, số request gửi đúng 5/giây).

### Competition bị pause (treo)

| Chỉ số                                  | HTTP – trước (gọi thẳng) | HTTP – sau (qua gateway) | S1 – trước (TCP thẳng) | S1 – sau (scoring + breaker) |
| --------------------------------------- | -----------------------: | -----------------------: | ---------------------: | ---------------------------: |
| Còn treo lúc khôi phục                  |        100% (98 request) |                       0% |      100% (98 request) |                           0% |
| Lỗi có thân JSON (có `code`)            |                       0% |                     100% |                     0% |                         100% |
| Thời gian chờ kết quả, p50              |                     20 s |                     10 s |                 19,9 s |                     **1 ms** |
| Thời gian chờ kết quả, p95              |                   29,2 s |                     10 s |                 29,1 s |                          3 s |
| Từ khôi phục tới request mới thành công |                   157 ms |                    85 ms |                  79 ms |                        2,7 s |
| Thành công trong 30 s sau khi khỏe lại  |                     100% |                     100% |                   100% |                        91,3% |

### Competition bị stop (sập hẳn)

| Chỉ số                                  | HTTP – trước (gọi thẳng) | HTTP – sau (qua gateway) | S1 – trước (TCP thẳng) | S1 – sau (scoring + breaker) |
| --------------------------------------- | -----------------------: | -----------------------: | ---------------------: | ---------------------------: |
| Lỗi có thân JSON (có `code`)            |                       0% |                     100% |                     0% |                         100% |
| Lỗi thô (lỗi mạng)                      |                     100% |                       0% |                   100% |                           0% |
| Còn treo lúc khôi phục                  |                       0% |                       0% |                     0% |                           0% |
| Thời gian chờ kết quả, p50 / p95        |                 2 / 4 ms |                 3 / 5 ms |               2 / 3 ms |                     1 / 2 ms |
| Từ khôi phục tới request mới thành công |                    49 ms |                   129 ms |                  50 ms |                        1,3 s |
| Thành công trong 30 s sau khi khỏe lại  |                     100% |                     100% |                   100% |                          96% |

Mã lỗi ở ô "S1 – sau" (mỗi lượt): khi pause, 34 `COMPETITION_TIMEOUT` và 126 `COMPETITION_CIRCUIT_OPEN`; khi stop, 7
`COMPETITION_UNAVAILABLE` và khoảng 146 `COMPETITION_CIRCUIT_OPEN`. Ba lượt của mỗi ô cho gần như cùng số.

Bảng đầy đủ (11 chỉ số cho mỗi kiểu lỗi) do `analyze.mjs` sinh ra. Dữ liệu thô của từng lượt giữ nội bộ.

## 4. Phân tích và kết luận

1. **Khi competition treo, lớp xử lý đặt trần cho thời gian chờ.** Gọi thẳng thì cả 98 request đều treo cho tới lúc competition
   hoạt động lại (p50 ≈ 20 s, p95 ≈ 29 s, tức bằng thời gian lỗi còn lại, không có giới hạn). Qua gateway mọi request nhận
   504 `GATEWAY_TIMEOUT` đúng 10 giây; mốc này bằng timeout 10 giây của FE, nên FE không phải tự cắt.
2. **Circuit breaker rút thời gian chờ ở S1 từ 3 giây xuống gần 0.** Chỉ có timeout thì mỗi lệnh S1 chờ đủ 3 giây. Có breaker,
   sau 5 lỗi liên tiếp mạch mở, phần lớn lệnh bị từ chối ngay (p50 = 1 ms) bằng 503 `COMPETITION_CIRCUIT_OPEN`. p95 vẫn 3 giây
   vì cứ hết 10 giây mạch lại cho lượt thử đi qua và lượt đó chờ đủ timeout. Kết quả khớp với [thu-nghiem-loi.md](thu-nghiem-loi.md)
   (p50 16 ms khi treo, đo qua gateway trên Docker).
3. **Khi competition sập, mọi cách đều thất bại tức thì (vài ms), khác nhau ở nội dung lỗi.** Gọi thẳng chỉ nhận lỗi mạng thô
   (`ECONNREFUSED`, kết nối bị đóng). Qua lớp xử lý, 100% lỗi là JSON có `code` (`SERVICE_UNAVAILABLE`,
   `COMPETITION_UNAVAILABLE`, `COMPETITION_CIRCUIT_OPEN`) để FE và laptop sân rẽ nhánh. Gateway thêm khoảng 1 ms.
4. **Đánh đổi của breaker: hồi phục chậm hơn vài giây.** Đường không có breaker có request mới thành công trong dưới 200 ms
   sau khi competition trở lại. Ô có breaker mất 1,3 s (stop) đến 2,7 s (pause), và 4–9% request trong 30 giây sau khi khỏe lại
   vẫn bị từ chối, vì mạch đang mở thì phải chờ hết kỳ 10 giây mới thử lại. Laptop sân gửi lại khi nhận 503 nên không mất lệnh,
   chỉ chậm tối đa 10 giây. Server giả bật lại tức thì, nên số hồi phục chưa tính thời gian khởi động thật của competition.
5. **Một pha treo ngắn hơn 10 giây không lộ ra với người dùng web.** Request gửi vào 10 giây cuối của pha pause vẫn nhận **200**
   khi competition chạy lại, vì gateway còn đang giữ request tới upstream. Lỗi chỉ xuất hiện với request đã chờ đủ 10 giây.
