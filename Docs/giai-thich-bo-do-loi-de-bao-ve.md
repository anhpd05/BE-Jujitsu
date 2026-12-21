# Giải thích bộ đo lỗi (để bảo vệ)

Tài liệu này giải thích: (1) bài toán, (2) bộ đo chạy như thế nào từng bước, (3) mỗi con số trong báo cáo nghĩa là gì,
(4) cái gì đã đo thật và cái gì chưa, (5) các câu hỏi hội đồng có thể hỏi. Đọc theo thứ tự.

---

## 1. Bài toán trong một đoạn

Hệ thống ViJJ gồm nhiều service nhỏ (identity, competition, scoring, commerce) và một **gateway** đứng trước làm cửa vào.
Câu hỏi của chương "Độ tin cậy và xử lý lỗi": **khi một service (ở đây là `competition`) hỏng, người dùng gặp gì?**
Hai khả năng: chờ mãi không có gì (xấu), hoặc nhận lỗi rõ ràng sau một khoảng thời gian có giới hạn (tốt).

Hệ thống có sẵn các lớp xử lý lỗi (đã nằm trong code, không phải viết thêm cho bài đo):

| Lớp                                                            | Làm gì                                                                                                                                                                          | Ở đâu trong code                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Gateway                                                        | Chờ service tối đa **10 giây**; từ chối kết nối → trả **503**; quá 10 giây → trả **504**; thân lỗi có `code`, `requestId`                                                       | `apps/gateway/src/features/proxy/proxy.ts`                |
| Scoring gọi competition qua TCP (gọi là **S1**)                | Chờ tối đa **3 giây**; quá giờ → **504**, lỗi khác → **503**                                                                                                                    | `apps/scoring/src/features/matches/competition.client.ts` |
| **Circuit breaker** trên S1 (Tu Le thêm vào `main` ngày 21/12) | 5 lỗi 503/504 **liên tiếp** → "mở mạch" 10 giây: trả ngay **503** `COMPETITION_CIRCUIT_OPEN`, không gọi competition nữa; hết 10 giây cho một lượt thử, thành công thì đóng mạch | `apps/scoring/src/common/circuit-breaker.ts`              |
| Scoring báo "trận đã xong" qua RabbitMQ (gọi là **E1**)        | Chờ broker xác nhận tối đa **5 giây**, không được → 503 để sân gửi lại                                                                                                          | cùng file                                                 |
| FE (trình duyệt)                                               | Tự cắt sau 10 giây, cùng mốc với gateway                                                                                                                                        | `BaseWeb-Jujitsu/src/lib/http/custom.axios.ts`            |

Bài đo **không sửa các lớp này**. Nó chỉ chứng minh bằng số rằng chúng hoạt động, bằng cách so sánh với trường hợp **không có chúng**.

## 2. "Trước" và "sau" nghĩa là gì (dễ hiểu nhầm)

**"Trước/sau" không phải là phiên bản code cũ và mới.** Nó là:

- **Trước = gọi thẳng** vào competition, bỏ qua lớp xử lý lỗi. Đây là mô hình "nếu không có gateway và không có timeout của scoring thì người dùng gặp gì".
- **Sau = gọi qua lớp xử lý** (gateway cho đường web, scoring cho đường S1).

Có hai đường gọi, nên có bốn cột:

|                      | Trước (gọi thẳng)                         | Sau (qua lớp xử lý)                               |
| -------------------- | ----------------------------------------- | ------------------------------------------------- |
| **Đường web (HTTP)** | tới `competition:3002`                    | tới `gateway:3000` → chuyển tiếp competition      |
| **Đường S1 (TCP)**   | tới `competition:4002`, **không timeout** | qua scoring, **timeout 3 giây + circuit breaker** |

Đường S1 dùng lệnh `day-package.get` (lấy gói lịch thi đấu một ngày) vì nó **chỉ đọc**, không làm đổi dữ liệu trận nào.

## 3. Hai kiểu lỗi, và vì sao chọn hai kiểu này

| Kiểu        | Lệnh Docker    | Điều gì thực sự xảy ra                                                                                    | Người gọi thấy                                        |
| ----------- | -------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **Sập hẳn** | `docker stop`  | Tiến trình bị tắt, cổng đóng                                                                              | Bị từ chối kết nối **ngay lập tức** (`ECONNREFUSED`)  |
| **Treo**    | `docker pause` | Tiến trình bị đóng băng (cgroup freezer); hệ điều hành **vẫn nhận kết nối** nhưng không ai đọc và trả lời | Kết nối thành công, rồi **im lặng, không có lỗi nào** |

**Treo là kiểu nguy hiểm hơn**, vì không có lỗi để bắt: chỉ có thời gian trôi. Nó mô phỏng service bị kẹt (deadlock, quá tải, treo
vì DB), là loại sự cố khó nhất. Chọn cả hai để chứng minh lớp xử lý đúng ở cả hai trường hợp, không chỉ trường hợp dễ.

## 4. Một lượt đo diễn ra thế nào

Một "lượt" = một tổ hợp (kiểu lỗi × đường gọi × trước/sau) chạy một lần. Dòng thời gian:

```
 0s            30s                    60s                        ~60s+          +30s
 |--- bình thường ---|---- LỖI 30 giây ----|--- chờ khỏe lại ---|--- bình thường ---|
  tải đều 5 req/s     gây lỗi (stop/pause)   khôi phục + kiểm tra   tải vẫn chảy        dừng
```

Các bước `run.sh` làm (theo thứ tự thật trong code):

1. **Tìm container** `competition`, `gateway`, `scoring` theo **nhãn compose** (không theo tên, vì Coolify thêm hậu tố ngẫu nhiên).
   Phải ra đúng 1 container mỗi loại, không thì dừng.
2. **Cổng kiểm tra khỏe** trước khi bắt đầu: phải đủ ba điều kiện (xem mục 6). Chưa khỏe thì **không gây lỗi**.
3. **Bật tải**: một container k6 (hoặc probe Node) gửi 5 yêu cầu mỗi giây vào hệ thống.
4. **Chờ 30 giây** ở trạng thái bình thường. Cuối pha này kiểm tra đã có yêu cầu trả 200 chưa. Chưa có thì dừng, vì
   cấu hình sai (sai `EVENT_ID`, sai khóa...) chứ không phải lỗi do thử nghiệm.
5. **Gây lỗi** (`docker stop` hoặc `docker pause`), ghi mốc `fault_start`. Chờ 30 giây.
6. **Khôi phục** (`docker start` hoặc `docker unpause`), ghi mốc `recover`.
7. **Chờ cổng khỏe** (tối đa 180 giây), ghi mốc `healthy`. Chờ thêm 30 giây rồi dừng tải.
8. Mọi mốc ghi vào `events.jsonl`; mọi yêu cầu ghi vào `requests.log`.

Cả ma trận = 2 lỗi × 2 đường × 2 (trước/sau) × 3 lần = **24 lượt**, khoảng 1 giờ.

### Cơ chế an toàn (vì chạy trên VPS dùng chung)

- Bấm Ctrl+C hay mất ssh: `trap` bắt tín hiệu, **đọc trạng thái thật** của container (`docker inspect`) rồi `unpause` hoặc `start` lại.
- Có thêm một **watchdog chạy độc lập**: nếu chính script bị giết cứng (`kill -9`, không trap được) thì sau ~4,5 phút nó vẫn đưa competition về chạy.
- Lý do cần đọc trạng thái thật: container bị `docker stop` bằng tay **không** được `restart: unless-stopped` tự bật lại.

## 5. Đo như thế nào (và vì sao đo kiểu đó)

### 5.1 Tải "mở", không phải tải "đóng"

- **Tải đóng**: mỗi người dùng ảo gửi yêu cầu, **chờ trả lời xong mới gửi tiếp**.
- **Tải mở** (đã dùng, `constant-arrival-rate` của k6): cứ mỗi 0,2 giây gửi một yêu cầu mới, **bất kể yêu cầu trước xong chưa**.

Vì sao quan trọng: khi competition treo, tải đóng làm các người dùng ảo bị kẹt và **ngừng gửi**, nên "trước" chỉ ghi nhận rất ít yêu cầu hỏng
và trông tốt hơn thực tế. Người dùng thật không đợi nhau, nên tải mở mới đúng. Đây là một trong các điểm đã sửa sau khi tự phản biện kế hoạch.

### 5.2 Đo thời gian bằng đồng hồ của mình, không dùng số của k6

k6 có số `http_req_duration`, nhưng số này **không tính thời gian tra DNS và thiết lập kết nối**. Nên mỗi yêu cầu ghi `Date.now()` lúc
gửi và lúc xong, ghi ra **hai dòng JSON** (`sent` và `done`). Yêu cầu treo mãi không bao giờ có dòng `done`, nhưng vẫn còn dòng `sent`
nên đếm được.

### 5.3 "Trước" cho S1 dùng chương trình riêng (probe)

k6 chỉ nói HTTP, không nói được giao thức TCP của Nest. Nên "trước" của S1 là `s1-probe.mjs`: dùng **đúng client của Nest** như scoring,
chỉ **thiếu** timeout 3 giây. Như vậy so sánh công bằng: chỉ khác lớp xử lý.

### 5.4 Timeout của k6 ở cột "trước" = 120 giây

Để yêu cầu treo **còn treo** tới lúc khôi phục, k6 không tự cắt giùm. (Ở cột "sau", gateway tự cắt ở 10 giây.)

## 6. Cổng "khỏe lại" gồm ba điều kiện, vì sao

Competition khởi động theo thứ tự: **mở HTTP trước**, rồi mới nhận TCP và RabbitMQ. Nếu chỉ kiểm HTTP thì sẽ tưởng đã khỏe trong khi S1
và E1 chưa dùng được. Nên cổng khỏe kiểm cả ba:

1. `/api/competition/health` trả 200;
2. kết nối TCP tới cổng 4002 được;
3. queue `competition.match-finished` trên RabbitMQ có ít nhất 1 consumer.

## 7. Năm chỉ số trong báo cáo

Tính trên các yêu cầu **gửi trong khoảng lỗi**, trừ 10 giây cuối (vì sao trừ: xem câu hỏi 9).

| Chỉ số                            | Nghĩa là                                                                                        | Kỳ vọng                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------- |
| % có kết quả trước lúc khôi phục  | Bao nhiêu yêu cầu nhận được _một câu trả lời nào đó_ (kể cả lỗi) trước khi competition chạy lại | "Trước/treo" ≈ 0%; "sau" = 100%              |
| Thời gian chờ p50 / p95           | Một nửa / 95% yêu cầu chờ không quá bấy nhiêu                                                   | "Sau/treo": 10 s (web); S1 gần 0 nhờ breaker |
| Số yêu cầu còn treo lúc khôi phục | Yêu cầu chưa có câu trả lời khi dịch vụ chạy lại                                                | "Trước/treo" = toàn bộ; "sau" = 0            |
| % lỗi có `code` so với lỗi thô    | Lỗi có cấu trúc (FE đọc được) hay lỗi mạng trần                                                 | "Sau" = 100% có `code`                       |
| Thời gian phục hồi                | Từ lúc dịch vụ chạy lại tới yêu cầu **mới** đầu tiên thành công                                 | Càng ngắn càng tốt                           |

p50 và p95 là "phân vị": p95 = 20 yêu cầu chậm nhất mỗi 100 yêu cầu, không tệ hơn số này. Dùng p95 thay vì "lớn nhất" để một yêu cầu bất thường không làm lệch.

## 8. Kết quả và cách đọc

(Số trung vị của 3 lần chạy. Bảng đầy đủ ở mục 3 của `Docs/do-tin-cay-va-xu-ly-loi.md`.)

- **Treo, gọi thẳng:** 98/98 yêu cầu treo tới khi dịch vụ chạy lại; chờ p50 ≈ 20 s, p95 ≈ 29 s. Không có giới hạn: nếu sự cố kéo dài 10 phút thì chờ 10 phút.
- **Treo, qua gateway (web):** 100% nhận 504 `GATEWAY_TIMEOUT` đúng **10 s**. Không yêu cầu nào treo.
- **Treo, qua scoring (S1, có breaker):** 5 lệnh đầu chờ 3 s rồi nhận 504; sau đó mạch mở, phần lớn lệnh bị từ chối **ngay** (p50 = 1 ms) bằng 503 `COMPETITION_CIRCUIT_OPEN`.
  p95 vẫn 3 s vì cứ 10 s mạch cho một lượt thử, lượt đó chờ hết timeout.
- **Sập, gọi thẳng:** lỗi sau vài ms nhưng là lỗi mạng thô.
- **Sập, qua lớp xử lý:** cũng vài ms nhưng là JSON có `code` (`SERVICE_UNAVAILABLE`, `COMPETITION_UNAVAILABLE`, `COMPETITION_CIRCUIT_OPEN`).
- **Phục hồi:** đường không có breaker có yêu cầu mới thành công dưới 0,2 s sau khi dịch vụ trở lại. Đường S1 có breaker chậm hơn:
  1,3 s (stop) đến 2,7 s (pause), và 4–9% yêu cầu trong 30 s đầu vẫn bị từ chối, vì mạch đang mở phải chờ hết kỳ 10 s. Đây là **đánh đổi có chủ ý** của breaker.

Điểm cần nói được: **lớp xử lý không làm hệ thống "không lỗi"**. Nó biến "treo vô hạn, không biết gì" thành "lỗi rõ ràng, có giới hạn thời gian, truy vết được bằng `requestId`".

## 9. Cái gì đã đo thật, cái gì chưa (nói thẳng với hội đồng)

**Đã đo thật** (24 lượt, đủ thông số của kế hoạch): chạy trên **máy cá nhân**, không dùng Docker.

| Thành phần                                                                                  | Thật hay giả                                                                                    |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Gateway                                                                                     | **Thật** (bản build `apps/gateway/dist/main.js`)                                                |
| Client S1 của scoring (`CompetitionClient`, timeout 3 s + circuit breaker, bản trên `main`) | **Thật**                                                                                        |
| Probe S1 (cột trước)                                                                        | **Thật**                                                                                        |
| Bộ phân tích, tính chỉ số                                                                   | **Thật**                                                                                        |
| Service `competition`                                                                       | **Giả lập**: một server nhỏ, "stop" = đóng cổng, "pause" = nhận kết nối nhưng giữ không trả lời |
| Công cụ tạo tải                                                                             | Một chương trình Node (cùng định dạng ghi nhận), **chưa phải k6**                               |
| Đường S1 "sau"                                                                              | Gọi thẳng `CompetitionClient`, **không** qua tầng HTTP và Mongo của scoring                     |

**Chưa đo:** `docker stop/pause` thật trên VPS, k6 thật, thời gian khởi động thật của competition (server giả bật lại tức thì, nên số "phục hồi <0,2 s" **không** phản ánh thời gian thật).
Bộ đo trên VPS đã chuẩn bị sẵn (`fault-k6-vps.sh`) và cần người chạy trên VPS.

**Câu nên nói:** "Số liệu hiện tại đo cục bộ với gateway và client thật, dịch vụ giải đấu giả lập để gây lỗi chính xác. Bộ đo trên VPS đã sẵn sàng; kết quả cục bộ cho thấy hành vi của lớp xử lý, còn số liệu VPS sẽ bổ sung độ trễ thật và thời gian khởi động."

## 10. Câu hỏi hội đồng có thể hỏi

**1. Sao không chạy trên VPS luôn?** Máy phát triển không có Docker chạy được lúc đó, và chạy trên VPS dùng chung làm competition lỗi thật với người dùng nên phải xin giờ. Bản cục bộ cho kết quả
trước, VPS để xác nhận. Bộ đo VPS có sẵn và đã kiểm tra logic điều khiển bằng Docker giả.

**2. Mô phỏng có đáng tin không?** Phần được đo là **hành vi của gateway và client scoring**, hai thứ này là mã thật. Competition chỉ cần hành xử đúng hai cách:
từ chối kết nối, hoặc nhận kết nối rồi im lặng. Server giả làm đúng hai việc đó. Phần khác biệt (thời gian khởi động) đã nói rõ là chưa đo.

**3. Vì sao `docker pause` mà không `kill`?** `kill` chỉ tạo lại kiểu "sập" (đã có `stop`). `pause` tạo kiểu "treo" là kiểu duy nhất làm yêu cầu chờ vô hạn mà không có lỗi, và là kiểu mà timeout sinh ra để xử lý.

**4. Có retry hay circuit breaker không?** Trả lời theo từng tầng:

- **Gateway: không retry, không circuit breaker**, chỉ timeout 10 s và lỗi có cấu trúc (đã kiểm trong `apps/gateway`). Đây là chủ ý trong thiết kế ban đầu
  (`Docs/archive/03-giao-tiep-giua-service.md`, bảng "Quy tắc thử lại": _gateway không retry, chỉ retry ở một tầng_). Lý do: nhiều tầng cùng retry thì số lần gọi nhân lên, dễ đè chết service đang yếu.
- **Scoring → competition (S1): có circuit breaker** (5 lỗi liên tiếp → từ chối ngay 10 s). Không retry đồng bộ: **laptop sân gửi lại** khi nhận 5xx, các lệnh được thiết kế gửi lại an toàn.
- Breaker đã được đo hai lần, cho kết quả khớp nhau: bài của Tu Le (`Docs/thu-nghiem-loi.md`, Docker thật, luồng mở trận, p50 khi treo giảm từ 3031 ms xuống 16 ms) và bài này (p50 S1 khi treo giảm từ 3 s xuống 1 ms).
- **Nếu hỏi "breaker có nhược điểm gì":** trong 10 s mạch mở, lệnh bị từ chối kể cả khi competition vừa sống lại; số đo cho thấy hồi phục chậm thêm 1–3 s. Sân gửi lại nên không mất lệnh.

**5. Competition hỏng thì kết quả trận có mất không?** Đây là **thiết kế, chưa đo trong bài này**: scoring gửi "trận đã xong" vào **RabbitMQ** (hàng đợi bền, tin được ghi xuống đĩa), không gửi thẳng cho competition. Competition chạy lại thì đọc tiếp hàng đợi.
Scoring chỉ trả lỗi nếu **RabbitMQ** không xác nhận trong 5 giây, và khi đó sân gửi lại. Competition bỏ qua tin trùng.

**6. Vì sao 5 yêu cầu/giây, 30 giây, 3 lần?** 5 req/s là tải nhẹ, đủ để mỗi giây có vài mẫu và không làm nghẽn VPS dùng chung. 30 giây lớn hơn timeout 10 s của gateway, nên thấy rõ cả phản ứng của lớp xử lý lẫn đoạn chờ. 3 lần để lấy trung vị và thấy kết quả ổn định (ba lần cho gần như cùng số, ví dụ 10.011 / 10.012 / 10.015 ms).
Đây không phải bài kiểm tra chịu tải; mục tiêu là hành vi khi lỗi, không phải sức chứa.

**7. Vì sao dùng k6?** Công cụ phổ biến cho kiểm thử tải, có sẵn mô hình tải mở. Cục bộ không chạy được nên dùng chương trình Node cùng định dạng ghi nhận; số liệu phân tích dùng chung một bộ code.

**8. Trung vị thay vì trung bình?** Một lượt bất thường (ví dụ VPS bận) kéo trung bình lệch; trung vị của 3 lần ít bị ảnh hưởng.

**9. Vì sao bỏ 10 giây cuối của khoảng lỗi?** Yêu cầu gửi ở giây thứ 25 của lỗi 30 giây thì gateway cần tới giây 35 mới trả 504, tức là **sau** lúc khôi phục. Nếu tính, nó bị coi nhầm là "còn treo". Bỏ 10 giây
cuối (đúng bằng timeout) áp dụng giống nhau cho mọi cột. Chi tiết thú vị: chính những yêu cầu đó nhận **200** vì competition chạy lại kịp: sự cố treo ngắn hơn 10 giây người dùng không thấy.

**10. "Trước" có phải là đối chứng công bằng không?** Có, vì chỉ khác lớp xử lý: cùng đường mạng, cùng client (probe dùng đúng client Nest), cùng tải, cùng thời điểm lỗi.

**11. Có chắc không có lỗi trong bộ đo?** Đã kiểm: bộ phân tích chạy trên dữ liệu tay có đáp án biết trước và khớp; `run.sh` chạy với Docker giả cho thấy dọn dẹp đúng khi bị ngắt giữa pha lỗi; 24/24 lượt hợp lệ,
trước lỗi 100% yêu cầu thành công, số yêu cầu gửi đạt 98–99% so với kế hoạch. Các lỗi tìm ra trong lúc làm cũng đã sửa (ví dụ `sleep` làm dọn dẹp trễ 30 giây).

## 11. Bản đồ file

| File                                | Vai trò                                                               |
| ----------------------------------- | --------------------------------------------------------------------- |
| `scripts/fault-k6/run.sh`           | Điều khiển một lượt: kiểm khỏe, bật tải, gây lỗi, khôi phục, dọn dẹp  |
| `scripts/fault-k6/run-matrix.sh`    | Chạy 24 lượt                                                          |
| `scripts/fault-k6/http.js`, `s1.js` | Kịch bản tải k6 (đường web, S1 "sau")                                 |
| `scripts/fault-k6/s1-probe.mjs`     | S1 "trước" (TCP thẳng, không timeout)                                 |
| `scripts/fault-k6/analyze.mjs`      | Tính chỉ số, sinh bảng và hình                                        |
| `scripts/fault-k6/local-sim/`       | Bộ mô phỏng cục bộ đã tạo ra số liệu hiện có                          |
| `Docs/fault-k6-vps.sh`              | Gói một file cho người chạy trên VPS                                  |
| `Docs/do-tin-cay-va-xu-ly-loi.md`   | Chương báo cáo (kỹ thuật)                                             |
| `Docs/thu-nghiem-loi.md`            | Bài đo của Tu Le: circuit breaker bật/tắt, luồng mở trận, Docker thật |
