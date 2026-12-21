# Đo lỗi competition bằng k6 (chương "Độ tin cậy và xử lý lỗi")

Gây lỗi `competition` (stop hoặc pause 30 giây) trong lúc có tải đều, rồi so hai cách gọi:

| Đường  | "Trước" (gọi thẳng, không lớp xử lý)                                     | "Sau" (qua lớp xử lý)                                                                                                                     |
| ------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `http` | k6 → `competition:3002/api/competition/public/events`                    | k6 → `gateway:3000/...` (proxy timeout 10 s, 503/504 có `requestId`)                                                                      |
| `s1`   | `s1-probe.mjs` → TCP `competition:4002` `day-package.get`, không timeout | k6 → `scoring:3005/api/scoring/venue/day-package` (S1 timeout 3 s, `toHttpError`, circuit breaker: 5 lỗi liên tiếp thì từ chối ngay 10 s) |

`day-package` chỉ đọc nên không đổi trạng thái trận nào trên VPS dùng chung.

## File

| File               | Việc                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `http.js`, `s1.js` | Kịch bản k6, tải mở (`constant-arrival-rate`), mỗi request hai dòng JSON `sent`/`done`       |
| `s1-probe.mjs`     | Chế độ "trước" của S1, chạy trong container tạm từ image scoring                             |
| `run.sh`           | Một lượt: cổng khỏe → tải → 30 s thường → gây lỗi 30 s → khôi phục → cổng khỏe → 30 s → dừng |
| `run-matrix.sh`    | 2 lỗi × 2 đường × 2 chế độ × 3 lần = 24 lượt, bỏ qua lượt đã xong                            |
| `analyze.mjs`      | Tính chỉ số, xuất bảng markdown và hình SVG                                                  |
| `results/`         | Dữ liệu thô, **không commit** (có trong `.gitignore`)                                        |

## Chạy trên VPS (một người làm, ngoài giờ có người dùng, báo nhóm trước)

Cần: `docker`, quyền `docker exec` vào container RabbitMQ (mặc định `vijj-rabbitmq`), `bash`.

```bash
# 1. Khóa venue: file quyền 0600, chỉ mount :ro vào k6. Không đưa qua biến môi trường hay tham số dòng lệnh.
install -m 600 /dev/null /opt/vijj/fault-k6-venue-key
read -rs KEY && printf '%s' "$KEY" > /opt/vijj/fault-k6-venue-key; unset KEY   # = SCORING_VENUE_API_KEY của Coolify

# 2. Giải và ngày có gói ngày công bố (xem scripts/competition-demo-schedule.mjs để biết eventId)
export EVENT_ID=… DAY=1 VENUE_KEY_FILE=/opt/vijj/fault-k6-venue-key
export COMPOSE_PROJECT=<tên project compose của Coolify>   # chỉ cần khi VPS có nhiều stack trùng tên service

# 3. Chạy thử MỘT lượt trước (bấm Ctrl+C giữa pha lỗi để thấy dọn dẹp trả competition về trạng thái chạy)
./run.sh --fault stop --path http --mode after --run 1

# 4. Cả ma trận (chạy lại lệnh này nếu bị ngắt: lượt đã xong được bỏ qua)
./run-matrix.sh

# 5. Chép results/ về máy, rồi:
node analyze.mjs            # → results/summary.md và ../../Docs/images/fault-k6-{stop,pause}.svg
```

Thử nhanh ở máy dev: `PRE_S=10 FAULT_S=10 POST_S=10 SKIP_RMQ_GATE=1 ./run.sh …` (đặt `--grace 3` khi chạy `analyze.mjs`).

## Cách đo và vì sao

- **Tải mở**, 5 request/giây. Tải đóng (VU chờ response rồi mới gửi tiếp) làm cột "trước" trông thành công hơn khi pause: VU treo thì ngừng gửi.
- **Giờ đo bằng `Date.now()`** ở hai đầu mỗi request, không dùng `http_req_duration` (không tính DNS và thời gian nối).
- **k6 timeout 120 s ở "trước"** để request treo còn treo khi tới lúc khôi phục.
- **Cổng khỏe** gồm cả ba: `/health` của competition, TCP 4002, và consumer của queue `competition.match-finished` trên RabbitMQ. Competition mở HTTP trước khi nhận TCP và RabbitMQ.
- **Container tìm theo nhãn compose**, không theo tên (Coolify thêm hậu tố ngẫu nhiên); phải ra đúng 1.
- **Dọn dẹp:** `trap` cho `EXIT INT TERM HUP PIPE`, đọc trạng thái thật (`paused` → unpause, `exited` → start), cộng một watchdog độc lập phòng khi script bị `kill -9`. `docker stop` bằng tay không được `restart: unless-stopped` bật lại.
- **Không gây lỗi nếu kịch bản sai:** sau pha đầu mà chưa có request nào trả 200 thì dừng, tránh đổ lỗi cấu hình cho lượt stop/pause.

## Chỉ số (mỗi ô là trung vị của các lượt chạy)

Tính trên request gửi trong `[bắt đầu lỗi, khôi phục − 10 s)`. Bỏ 10 giây cuối vì gateway cần tới 10 giây mới trả 504: request gửi ở giây 25 được trả lời _sau_ khôi phục dù không treo. Cùng cửa sổ cho mọi ô (`--grace` đổi giá trị).

1. % đã có kết quả trước lúc khôi phục.
2. Thời gian chờ p50/p95 (mọi request đã hoàn tất, kể cả sau khôi phục).
3. Số request còn treo lúc khôi phục.
4. % lỗi có thân JSON rõ ràng (có `code`) so với lỗi thô (lỗi mạng, HTTP không có `code`).
5. Từ lúc khôi phục tới request **mới** (gửi sau khôi phục) thành công đầu tiên: cũng kiểm tra client TCP của scoring có tự nối lại sau `docker start`.

`analyze.mjs` cảnh báo khi trước lỗi có dưới 95% request thành công, hoặc số request gửi lệch quá 10% so với `RATE × cửa sổ` (thiếu VU, tải bị nghẽn).
