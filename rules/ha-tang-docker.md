# Hạ tầng Docker (MongoDB, PostgreSQL, Redis, RabbitMQ) và chuỗi kết nối khi deploy

Mọi container trong `docker-compose.infra.yml` nằm chung network `vijj-nw` (bridge, tên cố định). Container gọi nhau bằng
**tên service** và **cổng trong container** (`postgresdb:5432`, `mongodb:27017`, `redis-scoring:6379`), không dùng IP
(đổi khi container tạo lại) và không dùng `localhost` (trong container là chính nó). Compose khác muốn tham gia thì khai
`networks: { vijj-nw: { external: true } }`. File dev không dùng `internal: true` vì sẽ chặn cổng `127.0.0.1:...`.

## Vì sao có hai kiểu chuỗi kết nối Mongo

MongoDB chạy replica set một node `rs0` (để có oplog, dùng được transaction và change stream). Khi client kết nối kiểu
replica set, Mongo tự giới thiệu thành viên là `mongodb:27017` (tên service trong `docker-compose.infra.yml`, đặt ở
`rs.initiate` trong healthcheck). Client sẽ đi tìm theo tên đó. Tên `mongodb` chỉ phân giải được **trong mạng Docker**.

| App chạy ở đâu | Hiểu tên `mongodb`? | `MONGO_URL` dùng |
|---|---|---|
| Máy dev Windows (`nx serve`, Compass) | Không | `mongodb://<user>:<pass>@127.0.0.1:27019/<db>?authSource=<db>&directConnection=true` |
| Container cùng mạng Docker (local hoặc VPS) | Có | `mongodb://<user>:<pass>@mongodb:27017/<db>?authSource=<db>&replicaSet=rs0` |

Khi đưa app vào Docker hoặc lên VPS: **chỉ đổi giá trị `MONGO_URL` trong `.env`, không sửa code.** Code luôn đọc chuỗi
kết nối từ biến môi trường, không ghi cứng host, cổng hay tham số.

## PostgreSQL và pgAdmin

Postgres không có replica set nên chỉ khác host và cổng:

| App chạy ở đâu | `DATABASE_URL` dùng |
|---|---|
| Máy dev Windows (`nx serve`) | `postgresql://<service>_user:<pass>@127.0.0.1:5432/<service>_db` |
| Container cùng mạng Docker (local hoặc VPS) | `postgresql://<service>_user:<pass>@postgresdb:5432/<service>_db` |

pgAdmin (`http://localhost:5050`) chạy trong Docker: khi Register Server điền Host `postgresdb` (tên service), Port `5432`, không điền
`localhost`. pgAdmin chỉ dùng ở máy dev; trên VPS không chạy, hoặc chỉ bind `127.0.0.1` và vào qua SSH tunnel.

## Redis

Mỗi service một container, không mật khẩu. Cổng máy dev là `1637x` (tránh Redis cài sẵn trên máy, thường chiếm `6379`),
trong mạng Docker đều là `6379`:

| Service | Máy dev (`nx serve`) | Container cùng mạng Docker (local hoặc VPS) | Lưu xuống đĩa |
|---|---|---|---|
| `scoring` | `redis://127.0.0.1:16379` | `redis://redis-scoring:6379` | AOF `always`, volume `redis_scoring_data` |
| `commerce` | `redis://127.0.0.1:16380` | `redis://redis-commerce:6379` | Không (mất khi restart là đúng thiết kế) |
| `competition` | `redis://127.0.0.1:16381` | `redis://redis-competition:6379` | Không; dự phòng, chưa dùng |

Service chỉ dùng Redis của chính nó. Khi `competition` bắt đầu cần dữ liệu phải còn sau restart: đổi `command` của
`redis-competition` sang AOF và thêm volume như `redis-scoring`, rồi sửa `Docs/Architecture/07`.

RedisInsight (`http://localhost:5540`) tự có sẵn 3 kết nối `redis-scoring`, `redis-commerce`, `redis-competition` cổng
`6379` (khai bằng biến `RI_REDIS_HOST1..3` trong compose), xuất hiện sau khi đồng ý điều khoản ở lần mở đầu. Thêm tay thì
cũng điền tên service và cổng `6379`, không điền `localhost:1637x`. Chỉ dùng ở máy dev.

## RabbitMQ

Một container `rabbitmq:4.4-management`, user ứng dụng lấy từ `RABBITMQ_USER`/`RABBITMQ_PASSWORD` (tạo khi volume
`rabbitmq_data` còn trống; không có user `guest`). Ngưỡng bộ nhớ tuyệt đối 300 MiB ở `docker/rabbitmq/20-memory.conf`.

| App chạy ở đâu | `RABBITMQ_URL` dùng |
|---|---|
| Máy dev Windows (`nx serve`) | `amqp://<user>:<pass>@127.0.0.1:5672` |
| Container cùng mạng Docker (local hoặc VPS) | `amqp://<user>:<pass>@rabbitmq:5672` |

Trang quản trị `http://localhost:15672` đăng nhập bằng chính user đó; chỉ dùng ở máy dev.

Queue do **app tự khai** (`assertQueue`), broker không khai sẵn. Theo `Docs/Architecture/03` mục "Hạ tầng message":
quorum queue durable, tin `persistent: true`, publisher confirm, ack thủ công sau commit. Khai lại một queue đã có
với tham số khác (vd. đổi `x-delivery-limit`) bị `PRECONDITION_FAILED`: xóa queue ở trang quản trị rồi chạy lại app.

**Thử lại có giới hạn rồi vào DLQ** (đã thử trên 4.4.0): queue khai `x-queue-type: quorum`, `x-delivery-limit: 3`,
`x-dead-letter-exchange: ""`, `x-dead-letter-routing-key: <queue>.dlq`.

| Lỗi khi xử lý | Gọi | Kết quả đo |
|---|---|---|
| Hạ tầng (thử lại) | `channel.reject(msg, true)` | Giao 4 lần (1 + 3 lần thử lại) rồi vào DLQ |
| Nghiệp vụ vĩnh viễn | `channel.nack(msg, false, false)` | Vào DLQ ngay, giao 1 lần |
| **Sai:** hạ tầng bằng `nack(msg, false, true)` | | Giao lại **855 lần trong 3 giây**, không bao giờ vào DLQ |

Từ RabbitMQ 4.3, `nack` requeue không tăng `delivery-count` nên không tính vào `x-delivery-limit`; chỉ `reject` (hoặc
channel bị đứt khi còn tin chưa ack) mới tính ([tài liệu quorum queue](https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling)).

## Checklist khi deploy

- [ ] `MONGO_URL` của từng service đổi sang dạng `@mongodb:27017/...&replicaSet=rs0`; bỏ `directConnection=true`
- [ ] Cổng `27017` bên trong container, không dùng `27019` (cổng `27019` chỉ là cổng publish ra máy dev)
- [ ] Đổi tên service `mongodb` thì sửa luôn `host` trong `rs.initiate` của healthcheck và mọi `MONGO_URL`
- [ ] `REDIS_URL` của từng service đổi `127.0.0.1:<16379|16380|16381>` thành `redis-<service>:6379`
- [ ] Không publish cổng Redis trên VPS: Redis **cố ý không có mật khẩu** (D13, đánh đổi ở `Docs/Architecture/08`), lộ cổng là ai cũng đọc ghi được
- [ ] Trên VPS không publish cổng Mongo ra Internet (bỏ `ports:` hoặc chỉ bind IP nội bộ)
- [ ] App dùng user riêng của service (`scoring_user`, ...), không dùng `root`; `authSource` là database chứa user đó
- [ ] `DATABASE_URL` của từng service đổi host `127.0.0.1` thành `postgresdb`
- [ ] Không publish cổng Postgres; không chạy pgAdmin, RedisInsight trên VPS (hoặc chỉ bind `127.0.0.1` và vào qua SSH tunnel), không mở ra Internet hay Tailscale
- [ ] `RABBITMQ_URL` đổi `127.0.0.1:5672` thành `rabbitmq:5672`; không publish `5672`, `15672` trên VPS
- [ ] VPS dùng bộ mật khẩu riêng, không chép `.env` của máy dev

## Lỗi hay gặp

| Triệu chứng | Nguyên nhân |
|---|---|
| `getaddrinfo ENOTFOUND mongodb` khi chạy trên máy dev | Thiếu `directConnection=true` |
| `Transaction numbers are only allowed on a replica set member` | Mongo chưa chạy replica set (thiếu `--replSet` hoặc chưa `rs.initiate`) |
| `Authentication failed` | Sai `authSource`, hoặc volume khởi tạo bằng mật khẩu cũ (`MONGO_INITDB_*` và script init chỉ chạy khi volume trống) |
| `$'\r': command not found` trong log init Postgres | File `.sh` bị đổi sang CRLF; `.gitattributes` ép `*.sh` dùng LF, chạy `git add --renormalize .` |
| Đổi mật khẩu trong `.env` nhưng đăng nhập Postgres/pgAdmin vẫn đòi mật khẩu cũ | Script init và `PGADMIN_DEFAULT_*` chỉ chạy khi volume trống; đổi bằng lệnh hoặc `down -v` (mất dữ liệu) |
| `Bind for 127.0.0.1:<cổng> failed` / `Only one usage of each socket address` | Cổng máy dev đã bị chương trình khác chiếm (ví dụ Redis/Postgres cài sẵn trên Windows). Xem bằng `Get-NetTCPConnection -LocalPort <cổng>`; đổi cổng phía máy dev trong `ports:`, giữ cổng trong container |
| RedisInsight không có sẵn 3 kết nối | Chưa đồng ý điều khoản (EULA) lần đầu; đồng ý rồi tải lại trang |
| Tin lỗi hạ tầng bị giao lại liên tục, không vào DLQ | Consumer gọi `nack(msg, false, true)`; đổi sang `reject(msg, true)` (xem mục RabbitMQ) |
| `ACCESS_REFUSED` khi kết nối RabbitMQ | Sai user/mật khẩu, hoặc volume tạo bằng mật khẩu cũ (`RABBITMQ_DEFAULT_*` chỉ chạy khi volume trống) |
| `PRECONDITION_FAILED - inequivalent arg` | Queue đã có với tham số khác; xóa queue rồi khai lại |
