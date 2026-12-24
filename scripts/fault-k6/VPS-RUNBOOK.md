# Đo lỗi competition trên VPS: hướng dẫn thao tác

Người làm: một thành viên có quyền `docker` trên VPS chạy ViJJ (Coolify). Mất khoảng 1,5 giờ, trong đó chạy máy khoảng 1 giờ.

## Việc này làm gì

Gây lỗi service `competition` (dừng hẳn, rồi đóng băng) mỗi lần 30 giây, trong lúc có tải đều 5 request/giây, để đo:
gọi thẳng thì chờ bao lâu, qua gateway/scoring thì chờ bao lâu và nhận lỗi gì. Kết quả dùng cho chương "Độ tin cậy và xử lý lỗi".

**Mỗi lượt đo làm `competition` lỗi 30 giây trên hệ thống thật.** Chạy ngoài giờ có người dùng và báo nhóm trước khi bắt đầu.

## Cần xin người gửi trước

| Thứ                                                                    | Dùng để                       |
| ---------------------------------------------------------------------- | ----------------------------- |
| Khóa venue (giá trị `SCORING_VENUE_API_KEY` trong Coolify)             | Gọi `day-package` qua scoring |
| `EVENT_ID` của một giải có gói ngày đã công bố, và `DAY` (thường là 1) | Request S1 chỉ-đọc            |

Không dán khóa vào chat công khai hay commit vào git.

## Yêu cầu máy

`docker` dùng được không cần sudo (hoặc chạy bằng root), `bash`, `tmux` (khuyên dùng), có Internet để kéo image `grafana/k6:1.0.0`.
Không cần cài k6, Node hay gì khác lên VPS.

## Các bước

### 1. Chuẩn bị (làm một lần)

```bash
cd ~/fault-k6
docker ps >/dev/null && echo "docker ok"
docker ps --format '{{.Names}}' | grep -i rabbit        # tên container RabbitMQ; nếu khác vijj-rabbitmq:
# export RABBIT_CONTAINER=<tên>

# Tên project compose của Coolify (phải in ra đúng 1 tên):
export COMPOSE_PROJECT=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' \
  $(docker ps -q --filter label=com.docker.compose.service=competition))
echo "$COMPOSE_PROJECT"
```

Nếu `docker ps -q --filter ...` ra 0 hoặc nhiều hơn 1 container thì dừng lại và hỏi người gửi.

### 2. Khóa venue vào file quyền 0600

```bash
install -m 600 /dev/null ~/fault-k6/venue-key
read -rs K && printf '%s' "$K" > ~/fault-k6/venue-key; unset K      # dán khóa, bấm Enter (không hiện ra màn hình)
```

### 3. Kiểm tra giải và khóa trước khi gây lỗi

```bash
curl -s https://api.anhpddev.com/api/competition/public/events | head -c 400      # danh sách giải, xem id
curl -s -H "x-venue-key: $(cat ~/fault-k6/venue-key)" \
  "https://api.anhpddev.com/api/scoring/venue/day-package?eventId=<ID>&day=1" | head -c 300
```

Lệnh thứ hai phải ra JSON có dữ liệu trận. Ra `VENUE_KEY_INVALID` (401) là sai khóa; ra 404 là giải không công bố hoặc sai ngày.

```bash
export EVENT_ID=<ID> DAY=1 VENUE_KEY_FILE=$HOME/fault-k6/venue-key
```

### 4. Chạy thử MỘT lượt (khoảng 2–3 phút)

```bash
./run.sh --fault pause --path http --mode after --run 1
```

Đạt khi:

- dòng cuối là `Xong: .../results/pause-http-after-r1`;
- `docker ps` cho thấy `competition` đang `Up` và healthy;
- `grep -c 'status.*:504' results/pause-http-after-r1/requests.log` ra số lớn hơn 0 (gateway đã trả 504).

Thử thêm lượt dùng probe trong image scoring:

```bash
./run.sh --fault stop --path s1 --mode before --run 1
```

Nếu một trong hai lượt lỗi: **dừng, đừng chạy ma trận**, gửi lại dòng lỗi cuối và file `results/<lượt>/load.stdout`.

### 5. Chạy cả ma trận (24 lượt, khoảng 1 giờ)

```bash
tmux new -s fault           # để ssh rớt không mất
./run-matrix.sh
```

Bị ngắt thì chạy lại đúng lệnh `./run-matrix.sh`: lượt đã xong được bỏ qua. `tmux attach -t fault` để quay lại.

### 6. Đóng gói và gửi lại kết quả

```bash
cd ~/fault-k6 && tar czf fault-k6-results.tar.gz results
ls -la fault-k6-results.tar.gz
```

Gửi file `fault-k6-results.tar.gz` cho người gửi. Dữ liệu chỉ để nội bộ, đừng đưa lên git hay chỗ công khai.
Dọn khóa sau khi xong: `shred -u ~/fault-k6/venue-key` (hoặc `rm`).

### 7. Kiểm tra lại hệ thống

```bash
docker ps --filter label=com.docker.compose.service=competition      # Up, healthy
```

Mở trang giải trên web production, thấy tải bình thường.

## Gặp sự cố

| Tình huống                                      | Làm gì                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Bấm Ctrl+C giữa chừng                           | An toàn: script tự `unpause` hoặc `start` lại `competition`. Kiểm tra bằng `docker ps`                   |
| Mất ssh, script chết đột ngột                   | Có watchdog tự trả `competition` về trạng thái chạy sau khoảng 4–5 phút. Muốn ngay thì làm tay (dưới)    |
| `competition` vẫn paused                        | `docker unpause <id>`                                                                                    |
| `competition` đang exited                       | `docker start <id>`                                                                                      |
| `Tìm thấy 0 container` hoặc nhiều hơn 1         | Kiểm tra lại `COMPOSE_PROJECT` ở bước 1                                                                  |
| `Hệ thống chưa khỏe ... không gây lỗi`          | Có service chưa healthy hoặc RabbitMQ chưa có consumer. Chờ ổn định rồi chạy lại; script chưa gây lỗi gì |
| `Trước khi gây lỗi chưa có request nào trả 200` | Sai `EVENT_ID`/`DAY`/khóa. Quay lại bước 3                                                               |
| `Image scoring thiếu @nestjs/microservices`     | Báo người gửi; chỉ ảnh hưởng đường `s1` chế độ `before`                                                  |

Lấy `<id>`: `docker ps -a --filter label=com.docker.compose.service=competition -q`.

## Biến tùy chọn

`RATE` (mặc định 5 request/giây), `PRE_S`/`FAULT_S`/`POST_S` (mặc định 30 giây mỗi pha), `GATE_MAX_S` (chờ khỏe lại tối đa, mặc định 180),
`K6_IMAGE`, `NET` (mạng Docker; mặc định tự lấy từ container gateway), `RABBIT_CONTAINER`. Đừng đổi các giá trị này khi chạy ma trận thật,
trừ khi người gửi yêu cầu.
