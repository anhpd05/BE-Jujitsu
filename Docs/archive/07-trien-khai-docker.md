# 07 — Triển khai Docker

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Tài liệu này là **thiết kế** cho bản chạy trên VPS. Hạ tầng dev đã chạy thật trong `BE-Jujitsu/docker-compose.infra.yml` (xem mục [Hạ tầng dev](#hạ-tầng-dev-docker-composeinfrayml)); Dockerfile của app và compose đầy đủ chưa có. Nguồn: báo cáo giữa kì mục 2.3, 3.3, 5.6–5.7 và 6.1. Các giới hạn RAM, cỡ máy và thời gian khôi phục là giả định của nhóm (**GĐ**), phải đo lại bằng `docker stats` và load test. Năm khối kho dữ liệu trong khung compose (`mongodb`, `redis-scoring`, `redis-commerce`, `postgresdb`, `rabbitmq`, kèm script tạo user và file cấu hình RabbitMQ) đã chạy nguyên văn cùng lúc ngoài repo trên Docker Desktop: cả 5 lên `healthy` sau khoảng 20 giây, RAM khi rảnh: mongo 439 MiB, rabbitmq 135 MiB, postgres 32 MiB, mỗi Redis khoảng 9 MiB. Cách đóng image app cũng đã chạy thử. Các service app, nginx, certbot và máy ảo Google Cloud thật chưa chạy. Lý do chọn phiên bản là quyết định D33 ở [08](08-quyet-dinh-va-gioi-han.md). Tên service kho dữ liệu đổi từ `postgres`, `mongo` sang `postgresdb`, `mongodb` ngày 15/11/2026 cho khớp code.

## Danh sách container

Bản bảo vệ chạy các container dưới đây trên **1 VPS**, mỗi service 1 bản. Số bản của vận hành mục tiêu nằm ở mục "Môi trường vận hành mục tiêu (2 VPS)".

| Container | Image | Cổng | Giới hạn RAM (GĐ) | Network | Ghi chú |
|---|---|---|---|---|---|
| `nginx` | `nginx` + `certbot` cấp, gia hạn chứng chỉ | **80, 443** (cổng duy nhất publish ra Internet) | 128 MB | `edge`, `internal` | `app.` → Web quản trị, `api.` → `gateway` (kể cả kênh V của laptop sân và IPN SePay). Cache 5 s cho GET công khai; `limit_req`, commerce tối đa 400 req/s, phần dư trả 429 |
| `web` | Build từ Web quản trị (Next.js) | 3100 nội bộ (**đề xuất mới**) | 512 MB | `internal` | CMS cho BTC (cổng Trọng tài không nằm ở đây mà chạy trên laptop sân); gọi API qua `api.` → `gateway` |
| `gateway` | Build từ `apps/gateway` | 3000 nội bộ | 256 MB | `internal` | Kiểm JWT, kiểm token thiết bị của laptop sân (V), timeout 10 s, không nghiệp vụ, không cache |
| `identity` | Build từ `apps/identity` | 3001 nội bộ | 384 MB | `internal` | Mount `jwt-private.pem`; bcrypt, JWT 15 phút, refresh token xoay vòng |
| `competition` | Build từ `apps/competition` | 3002 + TCP 4002 nội bộ | 384 MB | `internal` | Nhận S1, S2; phát E2 qua outbox |
| `commerce` | Build từ `apps/commerce` | 3004 nội bộ | 384 MB | `internal`, `edge` | Saga SePay, job hết hạn, đối soát 15 phút; cần đường ra Internet để gọi SePay (xem lưu ý mạng) |
| `scoring-writer` | Image `scoring`, vai trò writer | 3005 nội bộ (**đề xuất mới**) | 256 MB | `internal` | Nhận V (qua nginx và `gateway`), bỏ trùng theo số thứ tự, ghi MongoDB, gọi S1, phát E1 |
| `scoring-live` | Image `scoring`, vai trò live | 3003 nội bộ | 256 MB | `internal` | Socket.IO chỉ WebSocket, phát điểm từ Redis pub/sub; không ghi dữ liệu |
| `postgresdb` | `postgres:17-trixie` | Không publish (dev: 5432) | 1 GB | `internal` | 1 container, 3 database, 3 user riêng |
| `mongodb` | `mongo:8.0` | Không publish (dev: 27019) | 1 GB | `internal` | 2 database, 2 user riêng (+ `commerce_content_db` dự phòng); replica set một node `rs0` + keyFile; `--wiredTigerCacheSizeGB 0.5` |
| `redis-scoring` | `redis:7.4` | Không publish (dev: 16379) | 128 MB | `internal` | AOF `appendfsync always`; `maxmemory 64mb`, `noeviction` |
| `redis-commerce` | `redis:7.4` | Không publish (dev: 16380) | 128 MB | `internal` | Chặn sớm giữ chỗ bằng Lua, TTL 10 phút; không AOF, không snapshot; `maxmemory 64mb`, `noeviction` |
| `redis-competition` | `redis:7.4` | Không publish (dev: 16381) | 128 MB | `internal` | **Dự phòng** cho `competition`, chưa có key nào; không AOF, không snapshot; `maxmemory 64mb`, `noeviction` |
| `rabbitmq` | `rabbitmq:4.4-management` | Không publish (dev: 5672; 15672 trang quản trị) | 512 MB | `internal` | Queue durable: E1, E2 và DLQ; volume `rabbitmq_data` giữ queue và tin qua lần khởi động lại; ngưỡng bộ nhớ đặt tuyệt đối 300 MiB; user riêng của ứng dụng |
| `scoring-venue` | Image `scoring`, vai trò venue | Cổng LAN của laptop sân, IP tĩnh (số cổng chưa chốt) | ~256 MB (GĐ) | `internal`, `edge` | **Profile `venue`**, chạy trên laptop sân; gọi `CLOUD_API_URL` qua HTTPS |
| `redis-venue` | `redis:7.4` | Không publish | ~128 MB (GĐ) | `internal` | **Profile `venue`**, trên laptop sân: điểm đang chấm, hàng nợ, hàng chờ trận; AOF `appendfsync always` (có thể là bản duy nhất của thao tác khi sân mất mạng) |

Chỉ `nginx` publish cổng 80/443 ra máy host; mọi cổng service (3000–3005, 3100, 4002) và cổng kho dữ liệu đều không publish. Cổng ghi "dev" chỉ mở trong `docker-compose.infra.yml` trên máy cá nhân của lập trình viên (Redis 16379, 16380 và 16381; tránh `6379` vì máy dev thường có Redis cài sẵn) để xem dữ liệu.

Scoring là **một app, một image, ba vai trò** (`scoring-writer`, `scoring-live`, `scoring-venue`) chọn bằng cấu hình vai trò khi khởi động (tên biến chưa chốt). Ba vai trò không phải ba service mới.

Dự toán RAM trên VPS (GĐ): giới hạn các container ≈ 5,5 GB, cộng hệ điều hành và Docker ≈ 1 GB, tổng ≈ 6,5 GB, tức ≈ 41% của 16 GB, dưới ngưỡng 70%. Chế độ một máy cộng thêm `scoring-venue` và `redis-venue` (≈ 384 MB), tổng ≈ 6,9 GB, nên laptop dự phòng cần RAM trên 8 GB.

## Tách dữ liệu ở mức hạ tầng

### Postgres: một container, ba database, ba user

```bash
#!/usr/bin/env bash
# docker/postgres/init/01-create-dbs.sh
# Mỗi service một database và một user. User của service này KHÔNG có quyền trên database khác.
# File .sql không thay được biến môi trường, nên mật khẩu truyền vào psql bằng -v và dùng dạng :'tên_biến'.
set -euo pipefail
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v identity_pw="$IDENTITY_DB_PASSWORD" \
  -v competition_pw="$COMPETITION_DB_PASSWORD" \
  -v commerce_pw="$COMMERCE_DB_PASSWORD" <<'EOSQL'
CREATE USER identity_user    WITH PASSWORD :'identity_pw';
CREATE USER competition_user WITH PASSWORD :'competition_pw';
CREATE USER commerce_user    WITH PASSWORD :'commerce_pw';

CREATE DATABASE identity_db    OWNER identity_user;
CREATE DATABASE competition_db OWNER competition_user;
CREATE DATABASE commerce_db    OWNER commerce_user;

-- Chặn quyền kết nối mặc định của PUBLIC để user khác không vào được
REVOKE CONNECT ON DATABASE identity_db    FROM PUBLIC;
REVOKE CONNECT ON DATABASE competition_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE commerce_db    FROM PUBLIC;
EOSQL
```

Mật khẩu thật lấy từ biến môi trường của container `postgresdb` (xem khung compose). Phải là file `.sh`: image chạy file `.sql` trong `docker-entrypoint-initdb.d` nguyên văn, nên `'${IDENTITY_DB_PASSWORD}'` sẽ thành mật khẩu là chuỗi `${IDENTITY_DB_PASSWORD}` (đã thử: mật khẩu thật bị từ chối, chuỗi đó đăng nhập được). Script chỉ chạy khi volume còn trống.

Đã chạy thử script `.sh` trên `postgres:17-trixie` (17.11): 3 user không có quyền tạo database và không phải superuser; đăng nhập bằng mật khẩu có dấu nháy đơn và khoảng trắng chạy được; mật khẩu sai hoặc chuỗi `${...}` bị từ chối; `identity_user` vào `commerce_db` bị từ chối (`User does not have CONNECT privilege`); chủ database tạo bảng có cột `uuid DEFAULT gen_random_uuid()` không cần cài extension. Lưu ý khi tự thử: image cho phép kết nối từ `127.0.0.1` trong container mà không hỏi mật khẩu (`trust` trong `pg_hba.conf`), nên phải thử từ container khác qua mạng Docker.

Giữ giới hạn kết nối: `max_connections` mặc định 100 (đã đo trên 17.11). Bản bảo vệ 1 VPS có 3 bản dùng PostgreSQL (identity, competition, commerce, mỗi service 1 bản), mỗi bản pool 5 kết nối, tổng 15. Vận hành mục tiêu có 6 bản (mỗi service 2 bản), tổng 30. Cả hai mức đều còn dư cho job nền, migration và công cụ quản trị. Đặt kích thước pool tường minh trong cấu hình TypeORM (`extra: { max: 5 }`), không dùng mặc định.

### Mongo: hai database, hai user

MongoDB là một container với **2 database**: `scoring_db` (của `scoring`) và `competition_content_db` (của `competition`: `articles`, `published_schedules`). Mỗi user chỉ có `readWrite` trên database của chính mình.

```js
// docker/mongo/init/01-create-users.js
// Tên user và biến mật khẩu dưới đây là ví dụ cho khung; mỗi user chỉ có quyền trên một database.
db = db.getSiblingDB('scoring_db');
db.createUser({ user: 'scoring_user', pwd: process.env.SCORING_DB_PASSWORD, roles: [{ role: 'readWrite', db: 'scoring_db' }] });

db = db.getSiblingDB('competition_content_db');
db.createUser({ user: 'competition_content_user', pwd: process.env.COMPETITION_CONTENT_DB_PASSWORD, roles: [{ role: 'readWrite', db: 'competition_content_db' }] });
```

File thật trong repo (`BE-Jujitsu/docker/mongo/init/01-create-users.js`) tạo thêm `commerce_content_user` trên `commerce_content_db`: **dự phòng**, `commerce` hiện chưa dùng Mongo. User đã tồn tại thì script bỏ qua, nên chạy tay lại được trên volume đã có dữ liệu.

MongoDB chạy dạng **replica set một node** (`rs0`). Lý do giữ replica set: có oplog (cần cho `mongodump --oplog`, chưa chạy thử), có transaction và change stream. Không phải vì `w: majority`: đã đo trên `mongo:8.0`, bản standalone vẫn nhận `w: "majority"` (nhưng từ chối transaction và change stream). Một node nghĩa là không có bản sao dự phòng. Xác thực nội bộ của replica set dùng keyFile (quyền 400, chủ sở hữu uid 999); X.509 là phương án khác, khung này không dùng. Hệ quả:

- Script tạo user ở trên vẫn chạy được: entrypoint của image tự bỏ `--replSet` và `--keyFile` trong lần khởi tạo đầu.
- Healthcheck tự gọi `rs.initiate` ở lần chạy đầu và chỉ báo thành công khi `db.hello().isWritablePrimary` là `true`. Không dùng `rs.status().ok` hay kết quả của `rs.initiate()` làm bằng chứng: đã đo, ngay sau `rs.initiate()` trả `ok: 1`, node còn khoảng 200 ms chưa ghi được.
- Tên thành viên lưu trong replica set là `mongodb:27017` (tên service). App trong cùng mạng Docker dùng `replicaSet=rs0`. Nơi nào không phân giải được tên `mongodb` (máy cá nhân khi dev, máy khác trong VPC) phải dùng `directConnection=true`, nếu không sẽ gặp lỗi `getaddrinfo ENOTFOUND mongodb`.
- `MONGO_INITDB_ROOT_*` và script init chỉ có tác dụng khi volume còn trống.

### Redis: ba container ở backend, một container ở sân

Chọn container riêng thay vì một Redis có ACL: dễ cấu hình, dễ giải thích ("mỗi service một kho"), mỗi container chỉ tốn khoảng 10 MB RAM khi rỗng. `redis-competition` là kho **dự phòng** (thêm ngày 15/11/2026 theo yêu cầu của nhóm): `competition` chưa có dữ liệu nào cần Redis, lịch gốc vẫn ở PostgreSQL; có sẵn container để khi cần (ví dụ cache) không phải sửa hạ tầng. Image `redis:7.4` không đặt mật khẩu và tắt `protected-mode` (đã đo). **Nhóm chốt giữ không mật khẩu** (15/11/2026, đánh đổi ghi ở [08](08-quyet-dinh-va-gioi-han.md)). Ranh giới duy nhất là không publish cổng và nằm trong mạng `internal`; mọi container cùng mạng đó vẫn gọi được Redis của nhau (đã thử: từ `redis-competition` gọi `redis-scoring` nhận `PONG`), nên "mỗi service một kho" là quy ước, chưa phải kiểm soát truy cập. Cần phân quyền thật thì thêm `--requirepass` hoặc ACL cho từng kho (chưa chạy thử).

Cả ba Redis ở backend đặt `maxmemory 64mb` và `maxmemory-policy noeviction`. Đã đo với `mem_limit 128m`: không đặt `maxmemory` thì Redis bị kernel dừng khi đầy bộ nhớ (`OOMKilled`, exit 137); đặt `maxmemory` thì lệnh ghi trả lỗi `OOM command not allowed` còn container vẫn chạy và đọc được. Dùng `noeviction` vì bộ đếm giữ chỗ không có TTL: nếu Redis tự xóa key thì số chỗ lệch mà không có lỗi. 64 MB là giá trị khởi đầu (GĐ), chưa đo theo tải thật.

| Redis | Nằm ở | Giữ gì | Độ bền |
|---|---|---|---|
| `redis-scoring` | Backend (VPS) | Bỏ trùng thao tác, pub/sub phát điểm, bản ghi điều phối mở trận `{matchId, openId, state}` | AOF `appendonly yes`, `appendfsync always`: tải ghi chỉ 16 thao tác/s nên chấp nhận được (đo được khoảng 250–370 lệnh/s trên Docker Desktop, chưa đo trên đĩa Google Cloud), và bản ghi điều phối phải bền trước khi gọi S1a |
| `redis-commerce` | Backend (VPS) | Chặn sớm giữ chỗ bằng Lua, TTL 10 phút | `appendonly no` và `save ""` (không AOF, không snapshot): mất dữ liệu khi restart là chấp nhận được vì bản có thẩm quyền ở `commerce_db` (`expires_at`). Lua phải trả mã riêng khi không có key và `commerce` dựng lại bộ đếm từ `commerce_db`. Phải tắt cả snapshot: đã thử, chỉ đặt `appendonly no` thì `docker stop` rồi `start` vẫn khôi phục bộ đếm cũ từ snapshot, lệch với `commerce_db` mà Lua không nhận ra; đặt thêm `save ""` thì key mất như mong muốn |
| `redis-competition` | Backend (VPS) | Dự phòng, chưa có key nào | `appendonly no` và `save ""` như `redis-commerce`: chưa có dữ liệu nên chọn mặc định không ghi đĩa. Khi dùng cho dữ liệu phải còn sau restart thì đổi sang AOF và thêm volume như `redis-scoring`, rồi cập nhật bảng này |
| `redis-venue` | Laptop sân (profile `venue`) | Điểm đang chấm, hàng nợ, hàng chờ trận từng thảm | AOF `appendfsync always` (mặc định `everysec` có thể mất khoảng 1 giây ghi gần nhất khi mất điện), cộng file JSON sao lưu gói ngày trên đĩa. File JSON chỉ khôi phục gói ngày, không thay nhật ký thao tác. AOF không chống được hỏng hay mất ổ đĩa |

## Khung `docker-compose.yml`

Đây là **khung tham khảo để đọc**, không phải tệp đã chạy thử. Giá trị thật lấy từ `.env`. Mỗi service có cả `build:` (build trên máy của nhóm) và `image:` (VPS kéo đúng phiên bản đã đẩy lên Artifact Registry). Tên volume và biến minh họa trong khung (ví dụ `IMAGE_REGISTRY`, `IMAGE_TAG`) chưa được báo cáo quy định, chốt khi viết compose thật.

```yaml
# Khung tham khảo; giá trị thật lấy từ .env. Không có service tunnel (không dùng cloudflared, ngrok).
networks:
  edge: {}
  internal: { internal: true }   # Không ra Internet

services:
  nginx:
    image: nginx:stable          # cấu hình: app. -> web:3100, api. -> gateway:3000, cache 5s, limit_req
    ports: ["80:80", "443:443"]  # Cổng duy nhất publish ra Internet
    networks: [edge, internal]
    mem_limit: 128m
    volumes: ["letsencrypt:/etc/letsencrypt:ro", "certbot_webroot:/var/www/certbot:ro"]
    depends_on: [web, gateway]

  certbot:
    image: certbot/certbot       # HTTP-01 qua cổng 80 của nginx; gia hạn tự động
    networks: [edge]
    volumes: ["letsencrypt:/etc/letsencrypt", "certbot_webroot:/var/www/certbot"]

  web:
    build: { context: ., dockerfile: <Dockerfile của Web quản trị> }
    image: ${IMAGE_REGISTRY}/web:${IMAGE_TAG}
    networks: [internal]         # 3100, không publish
    mem_limit: 512m

  gateway:
    build: { context: ., dockerfile: apps/gateway/Dockerfile }
    image: ${IMAGE_REGISTRY}/gateway:${IMAGE_TAG}
    networks: [internal]         # 3000, không publish; chỉ nginx gọi vào
    mem_limit: 256m
    volumes: ["./keys/jwt-public.pem:/keys/jwt-public.pem:ro"]
    environment:
      IDENTITY_URL: http://identity:3001
      COMPETITION_URL: http://competition:3002
      COMMERCE_URL: http://commerce:3004
      SCORING_WRITER_URL: http://scoring-writer:3005
      SCORING_LIVE_URL: http://scoring-live:3003
    depends_on: [identity, competition, commerce, scoring-writer, scoring-live]

  identity:
    build: { context: ., dockerfile: apps/identity/Dockerfile }
    image: ${IMAGE_REGISTRY}/identity:${IMAGE_TAG}
    networks: [internal]
    mem_limit: 384m
    volumes: ["./keys/jwt-private.pem:/keys/jwt-private.pem:ro"]
    environment:
      DATABASE_URL: postgresql://identity_user:${IDENTITY_DB_PASSWORD}@postgresdb:5432/identity_db
    depends_on:
      postgresdb: { condition: service_healthy }

  competition:
    build: { context: ., dockerfile: apps/competition/Dockerfile }
    image: ${IMAGE_REGISTRY}/competition:${IMAGE_TAG}
    networks: [internal]
    mem_limit: 384m
    volumes: ["./keys/jwt-public.pem:/keys/jwt-public.pem:ro"]
    environment:
      DATABASE_URL: postgresql://competition_user:${COMPETITION_DB_PASSWORD}@postgresdb:5432/competition_db
      MONGO_URL: mongodb://competition_content_user:${COMPETITION_CONTENT_DB_PASSWORD}@mongodb:27017/competition_content_db?authSource=competition_content_db&replicaSet=rs0
      RABBITMQ_URL: amqp://${RABBITMQ_USER}:${RABBITMQ_PASSWORD}@rabbitmq:5672
    depends_on:
      postgresdb: { condition: service_healthy }
      mongodb: { condition: service_healthy }
      rabbitmq: { condition: service_healthy }

  commerce:
    build: { context: ., dockerfile: apps/commerce/Dockerfile }
    image: ${IMAGE_REGISTRY}/commerce:${IMAGE_TAG}
    networks: [internal, edge]   # Ngoại lệ duy nhất: cần ra Internet để gọi SePay
    mem_limit: 384m
    environment:
      SEPAY_BASE_URL: ${SEPAY_BASE_URL}
      SEPAY_MERCHANT_ID: ${SEPAY_MERCHANT_ID}
      SEPAY_MERCHANT_SECRET: ${SEPAY_MERCHANT_SECRET}
      SEPAY_IPN_SECRET: ${SEPAY_IPN_SECRET}

  # scoring-writer (3005) và scoring-live (3003): cùng image scoring, khác cấu hình vai trò
  scoring-writer:
    build: { context: ., dockerfile: apps/scoring/Dockerfile }
    image: ${IMAGE_REGISTRY}/scoring:${IMAGE_TAG}
    networks: [internal]
    mem_limit: 256m
    # + cấu hình vai trò = writer (tên biến chưa chốt); MONGO_URL, REDIS_URL=redis-scoring, RABBITMQ_URL, COMPETITION_TCP_*

  scoring-live:
    image: ${IMAGE_REGISTRY}/scoring:${IMAGE_TAG}
    networks: [internal]
    mem_limit: 256m
    # + cấu hình vai trò = live; chỉ cần REDIS_URL=redis-scoring

  # Laptop sân: profile venue, không chạy khi chỉ gọi `docker compose up -d` với COMPOSE_PROFILES trống
  scoring-venue:
    profiles: ["venue"]
    image: ${IMAGE_REGISTRY}/scoring:${IMAGE_TAG}
    networks: [internal, edge]   # edge: ra Internet bằng Wi-Fi riêng, gọi CLOUD_API_URL
    mem_limit: 256m
    # ports: publish cổng LAN của laptop sân trên IP tĩnh (số cổng chưa chốt)
    environment:
      CLOUD_API_URL: ${CLOUD_API_URL}   # https://api.<tên miền>
      DEVICE_TOKEN: ${DEVICE_TOKEN}
      REDIS_URL: redis://redis-venue:6379
    depends_on: [redis-venue]

  redis-venue:
    profiles: ["venue"]
    image: redis:7.4
    command: ["redis-server", "--appendonly", "yes", "--appendfsync", "always"]
    networks: [internal]
    mem_limit: 128m
    volumes: ["redis_venue_data:/data"]

  mongodb:
    image: mongo:8.0
    # Replica set một node + xác thực => bắt buộc keyFile (quyền 400, chủ uid 999). keyFile sinh lại mỗi lần khởi động; chỉ hợp với một node
    entrypoint:
      - bash
      - -c
      - |
        openssl rand -base64 756 > /tmp/mongo-keyfile
        chmod 400 /tmp/mongo-keyfile && chown 999:999 /tmp/mongo-keyfile
        exec docker-entrypoint.sh mongod --replSet rs0 --keyFile /tmp/mongo-keyfile --bind_ip_all --wiredTigerCacheSizeGB 0.5
    environment:
      MONGO_INITDB_ROOT_USERNAME: ${MONGO_ROOT_USER}
      MONGO_INITDB_ROOT_PASSWORD: ${MONGO_ROOT_PASSWORD}
      SCORING_DB_PASSWORD: ${SCORING_DB_PASSWORD}                           # script init đọc ba biến này
      COMPETITION_CONTENT_DB_PASSWORD: ${COMPETITION_CONTENT_DB_PASSWORD}
      COMMERCE_CONTENT_DB_PASSWORD: ${COMMERCE_CONTENT_DB_PASSWORD}         # dự phòng
    networks: [internal]
    mem_limit: 1g
    volumes:
      - mongo_data:/data/db   # scoring_db (điểm, kết quả trận) và competition_content_db
      - ./docker/mongo/init:/docker-entrypoint-initdb.d:ro
    healthcheck:   # lần đầu tự rs.initiate; chỉ healthy khi node đã là primary ghi được
      test: ["CMD-SHELL", "mongosh -u \"$$MONGO_INITDB_ROOT_USERNAME\" -p \"$$MONGO_INITDB_ROOT_PASSWORD\" --quiet --eval \"try { rs.status() } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongodb:27017' }] }) }; quit(db.hello().isWritablePrimary ? 0 : 1)\""]
      interval: 5s
      timeout: 10s
      retries: 30

  redis-scoring:
    image: redis:7.4
    command: ["redis-server", "--appendonly", "yes", "--appendfsync", "always", "--maxmemory", "64mb", "--maxmemory-policy", "noeviction"]
    networks: [internal]
    mem_limit: 128m
    volumes: ["redis_scoring_data:/data"]
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 5s, timeout: 3s, retries: 10 }

  redis-commerce:
    image: redis:7.4
    # Không AOF, không snapshot: mất khi restart là chấp nhận được, commerce dựng lại từ commerce_db
    command: ["redis-server", "--appendonly", "no", "--save", "", "--maxmemory", "64mb", "--maxmemory-policy", "noeviction"]
    networks: [internal]
    mem_limit: 128m
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 5s, timeout: 3s, retries: 10 }

  redis-competition:
    image: redis:7.4
    # Dự phòng, chưa dùng: mặc định không lưu đĩa; cần bền thì đổi sang AOF + volume như redis-scoring
    command: ["redis-server", "--appendonly", "no", "--save", "", "--maxmemory", "64mb", "--maxmemory-policy", "noeviction"]
    networks: [internal]
    mem_limit: 128m
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 5s, timeout: 3s, retries: 10 }

  postgresdb:
    image: postgres:17-trixie              # ghi rõ biến thể: đổi alpine <-> Debian trên cùng volume có thể lệch thứ tự sắp xếp chuỗi
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_ROOT_PASSWORD}
      IDENTITY_DB_PASSWORD: ${IDENTITY_DB_PASSWORD}          # script init đọc ba biến này
      COMPETITION_DB_PASSWORD: ${COMPETITION_DB_PASSWORD}
      COMMERCE_DB_PASSWORD: ${COMMERCE_DB_PASSWORD}
    networks: [internal]
    mem_limit: 1g
    volumes:
      - postgres_data:/var/lib/postgresql/data   # đúng cho PostgreSQL 17; từ 18 image đổi đường dẫn
      - ./docker/postgres/init:/docker-entrypoint-initdb.d:ro
    healthcheck:   # -h 127.0.0.1: không báo sẵn sàng khi máy chủ tạm của bước khởi tạo (chỉ nghe socket) còn chạy
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d postgres"]
      interval: 5s
      timeout: 3s
      retries: 20

  rabbitmq:
    image: rabbitmq:4.4-management
    hostname: rabbitmq                     # cố định: RabbitMQ lưu dữ liệu theo tên máy, đổi tên là không thấy dữ liệu cũ
    environment:
      RABBITMQ_DEFAULT_USER: ${RABBITMQ_USER}        # nếu không đặt, chỉ có user guest và guest chỉ vào được từ localhost
      RABBITMQ_DEFAULT_PASS: ${RABBITMQ_PASSWORD}    # chỉ có tác dụng khi volume còn trống
    networks: [internal]
    mem_limit: 512m
    volumes:
      - rabbitmq_data:/var/lib/rabbitmq   # queue durable và tin persistent nằm ở đây
      - ./docker/rabbitmq/20-memory.conf:/etc/rabbitmq/conf.d/20-memory.conf:ro   # vm_memory_high_watermark.absolute = 300MiB
    healthcheck:
      test: ["CMD", "rabbitmq-diagnostics", "-q", "check_port_connectivity"]
      interval: 10s
      timeout: 10s
      retries: 12

  # Còn lại (cùng network internal): volumes postgres_data, mongo_data, redis_scoring_data, rabbitmq_data, redis_venue_data, letsencrypt, certbot_webroot.
```

Lưu ý mạng:

- Network `internal: true` chặn container ra Internet. `commerce` cần gọi SePay (P) nên nằm thêm ở `edge` hoặc một network có đường ra ngoài; đây là ngoại lệ phải ghi rõ trong compose. `scoring-venue` ra Internet bằng Wi-Fi riêng của laptop để gọi `api.`.
- Đường vào từ Internet chỉ qua `nginx`. `gateway` và các service không có `ports:`, nên không lộ ra ngoài dù firewall của máy lỡ cấu hình sai (Docker tự thêm luật iptables đứng trước UFW, nên không dựa vào UFW để chặn cổng đã publish).
- Không dùng profile `venue` bằng lệnh `docker compose --profile venue up` không chỉ định service: lệnh đó bật cả các service mặc định.

## Image của app và bước migration

Mỗi app có một Dockerfile nhiều tầng trên `node:24-alpine`, build từ gốc repo. Các quy tắc dưới đây đã chạy thử với một app `identity` mẫu (NestJS 11, TypeORM); Dockerfile thật chưa có trong repo.

| Quy tắc | Lý do |
|---|---|
| Cài bằng `npm ci` với `package-lock.json` ở gốc repo; tầng chạy dùng `npm ci --omit=dev` | Mỗi lần build ra đúng các phiên bản đã khóa. Đây là lựa chọn của nhóm để đơn giản; `nx prune` vẫn tạo lockfile thu gọn, nhưng Dockerfile mà Nx sinh ra cài bằng `npm install -f`, và issue nrwl/nx#35344 báo kết quả cài đó không tất định. Đổi lại, image chứa dependency production của cả workspace, không chỉ của một app |
| Image chạy phải có `node_modules` | `nx build` của app NestJS không gói thư viện vào file JS; `dist/main.js` chỉ chứa mã của app |
| Thư viện lúc chạy cài ở `package.json` gốc và khai lại trong `package.json` của app | Ở lần thử, cài bằng `npm install -w <app>` làm `typeorm` nằm trong `apps/identity/node_modules` và bị gói lẫn vào `main.js` (3 MB thay vì 9 KB); cài ở gốc thì không |
| Copy thêm `libs/<lib>/dist` và `package.json` của lib vào image | App nạp lib nội bộ lúc chạy qua liên kết trong `node_modules` |
| Chạy bằng user `node` | Tiến trình trong container không có quyền root |
| Migration là lệnh riêng `node dist/migrate.js`, chạy bằng chính image của service trước khi khởi động bản mới | App đặt `synchronize: false`, `migrationsRun: false` nên không tự đổi bảng. File `src/migrate.ts` chỉ thành `dist/migrate.js` khi khai nó là entry point bổ sung của webpack (`additionalEntryPoints`). Chạy đúng một job migration cho mỗi database và không cho hai đợt deploy chạy job này cùng lúc |

Số đo ở lần thử: image 302 MB, RAM khoảng 37 MiB khi rảnh (giới hạn 384 MB).

## Biến môi trường

Mỗi app có `.env.example` riêng, chỉ chứa biến của chính nó. Địa chỉ mọi service và kho dữ liệu lấy từ biến môi trường, không đóng sẵn trong mã.

| App | Biến chính |
|---|---|
| `gateway` | `PORT`, `JWT_PUBLIC_KEY_PATH`, `IDENTITY_URL`, `COMPETITION_URL`, `COMMERCE_URL`, `SCORING_WRITER_URL`, `SCORING_LIVE_URL`, `PROXY_TIMEOUT_MS=10000`, `RATE_LIMIT_PER_MIN`; cấu hình kiểm token thiết bị cho kênh V (tên biến chưa chốt) |
| `identity` | `PORT`, `DATABASE_URL`, `JWT_PRIVATE_KEY_PATH`, `ACCESS_TOKEN_TTL=15m`, `REFRESH_TOKEN_TTL=7d` |
| `competition` | `PORT`, `TCP_PORT=4002`, `DATABASE_URL`, `MONGO_URL` (`competition_content_db`), `REDIS_URL` (`redis-competition`, dự phòng: chỉ khai khi code dùng), `RABBITMQ_URL`, `JWT_PUBLIC_KEY_PATH` |
| `scoring` writer | `PORT`, `MONGO_URL` (`scoring_db`), `REDIS_URL` (`redis-scoring`), `RABBITMQ_URL`, `COMPETITION_TCP_HOST`, `COMPETITION_TCP_PORT`, `TCP_TIMEOUT_MS=3000`, `JWT_PUBLIC_KEY_PATH`; cấu hình vai trò (tên biến chưa chốt) |
| `scoring` live | `PORT`, `REDIS_URL` (`redis-scoring`); cấu hình vai trò |
| `scoring` venue (laptop sân) | `CLOUD_API_URL` (`https://api.<tên miền>`), `DEVICE_TOKEN`, `REDIS_URL` (`redis-venue`); cấu hình vai trò |
| `commerce` | `PORT`, `DATABASE_URL`, `REDIS_URL` (`redis-commerce`), `RABBITMQ_URL`, `COMPETITION_TCP_HOST`, `COMPETITION_TCP_PORT`, `SEPAY_BASE_URL`, `SEPAY_MERCHANT_ID`, `SEPAY_MERCHANT_SECRET`, `SEPAY_IPN_SECRET`, `HOLD_TTL_SEC=600`, `JWT_PUBLIC_KEY_PATH` |

Ghi chú:

- `SEPAY_MERCHANT_ID`, `SEPAY_MERCHANT_SECRET` dùng để ký form checkout và gọi API SePay. `SEPAY_IPN_SECRET` **chỉ** dùng để kiểm IPN (header `X-Secret-Key`, so sánh chống timing attack; merchant cấu hình IPN Auth Type = SECRET_KEY) và tách khỏi secret ký form.
- Timeout gọi SePay (P) là 5 giây theo [03](03-giao-tiep-giua-service.md); báo cáo không đặt tên biến riêng cho giá trị này.
- `HOLD_TTL_SEC=600` giữ vì khớp TTL giữ chỗ 10 phút; bản có thẩm quyền là `expires_at` trong `commerce_db`.
- `COMPETITION_TCP_HOST`, `COMPETITION_TCP_PORT` chỉ cho scoring writer và commerce (S1, S2). Vai trò venue không gọi S1 trực tiếp.

File `.env` thật không được commit và không đưa vào image; chỉ commit `.env.example` không chứa bí mật.

## Healthcheck

Mọi app có `GET /health`: trả **200** khi sẵn sàng, **503** khi một phụ thuộc bắt buộc của **vai trò đó** không dùng được.

| App | `/health` kiểm gì |
|---|---|
| Service nghiệp vụ (`identity`, `competition`, `commerce`) | Kết nối tới kho dữ liệu của chính nó |
| scoring writer | Kho của writer (MongoDB, `redis-scoring`) |
| scoring live | `redis-scoring` |
| `gateway` | Không có kho nên chỉ kiểm tiến trình và cấu hình route |

Compose dùng healthcheck để chờ hạ tầng (PostgreSQL, MongoDB, RabbitMQ, ba Redis) sẵn sàng trước khi khởi động app. Với RabbitMQ, khi tự thử đừng chạy `docker exec ... rabbitmq-diagnostics` ngay sau `docker run` trên volume trống: lệnh chạy bằng root có thể tạo `.erlang.cookie` thuộc root trước khi broker kịp tạo, và broker thoát với lỗi `eacces` (đã gặp khi thử); healthcheck chu kỳ 5–10 giây không bị lỗi này. Cần phân biệt với mã lỗi nghiệp vụ: dependency không sẵn sàng, từ chối kết nối hoặc circuit mở trả 503; chờ quá hạn trả 504; vi phạm nghiệp vụ trả 4xx có mã.

## Các cách chạy

| Mục đích | Lệnh | Ghi chú |
|---|---|---|
| Lập trình hằng ngày | `docker compose -f docker-compose.infra.yml up -d` rồi `npx nx run-many -t serve` | Chỉ hạ tầng trong Docker, app chạy trên máy để debug nhanh. Cổng dev chỉ bind `127.0.0.1` (bảng ở mục Hạ tầng dev). Chuỗi kết nối MongoDB từ máy cá nhân dùng `directConnection=true` |
| Bản bảo vệ trên VPS (trình diễn chính) | `docker compose up -d` (`.env` để trống `COMPOSE_PROFILES`) | Một lệnh khởi động nginx + certbot, Web quản trị, `gateway`, 4 service, kho dữ liệu, RabbitMQ; mỗi service 1 bản. Không có service venue |
| Laptop sân | `docker compose up scoring-venue redis-venue` | `CLOUD_API_URL` = `https://api.<tên miền>`. Chỉ định đúng hai service để kích hoạt profile `venue` mà không bật các service mặc định |
| Dự phòng một máy | `.env` đặt `COMPOSE_PROFILES=venue`, rồi `docker compose up` | Toàn bộ hệ thống, kể cả venue, trên một laptop của nhóm. Dùng khi hội đồng yêu cầu chạy trên máy của nhóm hoặc không truy cập được VPS |

VPS và laptop sân là hai Docker Engine riêng nên mỗi máy chạy một lệnh. Bằng chứng "chạy cả hệ thống bằng một lệnh" là chế độ một máy; trên VPS, một lệnh khởi động toàn bộ thành phần phía máy chủ.

Chế độ một máy khi **không có Internet**: chuẩn bị trước image đã tải về máy, dữ liệu demo, cấu hình nginx dùng HTTP nội bộ (không xin chứng chỉ trực tuyến), địa chỉ API và socket của Web quản trị và App trỏ về máy cục bộ. Laptop dự phòng cần RAM trên 8 GB (GĐ).

### Hạ tầng dev (`docker-compose.infra.yml`)

Đã chạy thật trên Docker Desktop (15/11/2026). Mọi container nằm chung network bridge `vijj-nw` (tên cố định, compose khác tham gia bằng `external: true`); không đặt `internal: true` vì sẽ chặn cổng `127.0.0.1:...`. Container gọi nhau bằng tên service và cổng trong container, không dùng IP hay `localhost`.

| Service | Image | Cổng máy dev | Ghi chú |
|---|---|---|---|
| `mongodb` | `mongo:8.0` | `127.0.0.1:27019` | Replica set `rs0`; chuỗi kết nối từ máy dev thêm `directConnection=true` |
| `postgresdb` | `postgres:17-trixie` | `127.0.0.1:5432` | Script `docker/postgres/init/01-create-dbs.sh` |
| `pgadmin` | `dpage/pgadmin4:9.19` | `127.0.0.1:5050` | Chỉ dev. Register Server: host `postgresdb`, port `5432` |
| `redis-scoring` | `redis:7.4` | `127.0.0.1:16379` | AOF `always`, volume `redis_scoring_data` |
| `redis-commerce` | `redis:7.4` | `127.0.0.1:16380` | Không lưu đĩa |
| `redis-competition` | `redis:7.4` | `127.0.0.1:16381` | Dự phòng, không lưu đĩa |
| `redis-insight` | `redis/redisinsight:3.8` | `127.0.0.1:5540` | Chỉ dev. Có sẵn 3 kết nối (`RI_REDIS_HOST1..3`) sau khi đồng ý điều khoản lần đầu |
| `rabbitmq` | `rabbitmq:4.4-management` | `127.0.0.1:5672`, `127.0.0.1:15672` (quản trị) | User từ `.env`, không có `guest`; ngưỡng bộ nhớ 300 MiB; volume `rabbitmq_data`. Rảnh ~118 MiB |

Cổng Redis dev là `1637x` thay cho `6379–6381` vì máy dev thường có Redis cài sẵn chiếm `6379`; trong mạng Docker và trên VPS vẫn là `6379`. Mongo dev dùng `27019` cùng lý do. Bảng `MONGO_URL`, `DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL` cho máy dev và cho Docker/VPS, cùng checklist khi deploy, ở `BE-Jujitsu/rules/ha-tang-docker.md`. pgAdmin, RedisInsight và trang quản trị RabbitMQ **không** mở trên VPS.

### Triển khai bản bảo vệ trên VPS

| Hạng mục | Cách làm |
|---|---|
| Máy | VM Google Cloud `e2-standard-4` (4 vCPU / 16 GB), vùng Singapore (`asia-southeast1`), IP tĩnh |
| DNS | Bản ghi `A` cho `app.<tên miền>` và `api.<tên miền>` trỏ về IP tĩnh của VPS |
| Chứng chỉ | certbot dùng HTTP-01 qua cổng 80 (nginx phục vụ bước xác minh), cấp và tự gia hạn chứng chỉ cho cổng 443 |
| Image | Build sẵn trên máy của nhóm, đẩy lên Artifact Registry với phiên bản cố định; VPS chỉ kéo đúng phiên bản đã diễn tập, không build trên máy chủ |
| Migration | Với từng service dùng PostgreSQL, chạy `node dist/migrate.js` bằng image của service đó trước khi khởi động bản mới |
| Firewall | Chỉ mở công khai cổng 80, 443; SSH chỉ cho nguồn được phép (ví dụ qua IAP); không mở 3000–3005, 3100, 4002 và cổng của kho dữ liệu |
| Bí mật | Khóa SePay, mật khẩu cơ sở dữ liệu để trong tệp `.env` trên VPS; không đưa vào Git hay image |
| Giới hạn | `mem_limit` cho từng container; MongoDB giới hạn cache 0,5 GB; đặt cảnh báo ngân sách (chỉ thông báo, không tự chặn chi phí); dừng VPS khi không dùng |
| Sao lưu | `pg_dump` và `mongodump` chạy hằng ngày, tải lên Cloud Storage (B); snapshot ổ đĩa theo lịch của Compute Engine |
| Mạng sân | Router sân không có Internet. Laptop sân nối router bằng dây LAN (IP tĩnh, không default gateway), ra Internet bằng Wi-Fi riêng và gọi `https://api.` của VPS. Tắt Wi-Fi laptop sân là mất mạng thật, nên chứng minh được "mở tạm, báo sau" |

## IPN SePay

SePay chỉ gửi IPN tới URL HTTPS công khai. VPS có IP tĩnh và chứng chỉ từ certbot, nên merchant SePay (Test Mode, IPN Auth Type = SECRET_KEY) cấu hình IPN về **thẳng**:

`https://api.<tên miền>/api/commerce/payments/sepay/ipn`

Luồng: SePay → nginx → `gateway` → `commerce`. **Không cần đường hầm** (không dùng cloudflared, ngrok). Điều kiện: route IPN không được có màn hình đăng nhập hay thử thách chặn, và phải giữ nguyên body và header `X-Secret-Key` (gateway chỉ chuyển tiếp, không xử lý).

Script giả lập IPN gửi JSON kèm header `X-Secret-Key` hợp lệ theo `SEPAY_IPN_SECRET`. Script chỉ dùng ở **chế độ một máy** (dự phòng trên máy của nhóm), vì SePay không gọi được máy cục bộ. Ca thanh toán chạy bằng script này phải ghi rõ **không phải IPN sandbox thật**.

## Môi trường vận hành mục tiêu (2 VPS)

Kiến trúc không phụ thuộc số máy. Tách máy không đổi hợp đồng và mã nghiệp vụ, chỉ đổi cấu hình triển khai, địa chỉ kết nối (`DATABASE_URL`, `MONGO_URL`, `REDIS_URL`, `RABBITMQ_URL`) và chính sách mạng. Mục tiêu dùng **2 VPS** Google Cloud, cùng VPC, cùng zone (Singapore); mỗi máy chạy docker compose theo vai trò, mỗi máy một lệnh. Lý do tách: lúc cao điểm các tiến trình Node không tranh CPU, RAM trực tiếp với PostgreSQL, MongoDB, Redis và RabbitMQ.

| Máy | Chạy | vCPU / RAM / ổ đĩa |
|---|---|---|
| **VPS ứng dụng** | nginx + certbot, Web quản trị, `gateway` ×2, `identity` ×2, `competition` ×2, `commerce` ×2, `scoring-live` ×3, `scoring-writer` ×1 | 8 vCPU / 16 GB / 50 GB SSD (cấu hình tùy chỉnh; loại chuẩn gần nhất là `e2-standard-8`, 32 GB) |
| **VPS dữ liệu** | PostgreSQL (3 database, 3 user), MongoDB (2 database, 2 user), `redis-scoring`, `redis-commerce`, `redis-competition`, RabbitMQ | 4 vCPU / 16 GB / 100 GB SSD (`e2-standard-4`); phần RAM dư dành cho bộ nhớ đệm cơ sở dữ liệu (nâng `mem_limit` tương ứng) |

**Số bản (N+1):** gateway 2, identity 2, competition 2, commerce 2, scoring live 3, scoring writer 1: tổng **12 bản** trên VPS ứng dụng; Web quản trị 1 bản, không tính trong 12. Writer chỉ 1 bản vì laptop sân giữ hàng nợ khi writer hỏng nên không mất điểm.

**Mạng và firewall:**

- Chỉ VPS ứng dụng có IP tĩnh công khai và chỉ mở cổng 80, 443. Cổng nội bộ của các service trên VPS này không publish.
- VPS dữ liệu **không có IP công khai**. Cổng 5432, 27017, 6379, 6380, 6381, 5672 chỉ publish trên **IP nội bộ của VPC**; firewall của VPC chỉ nhận kết nối từ IP nội bộ của VPS ứng dụng.
- Quản trị SSH qua IAP (firewall cho cổng 22 từ dải `35.235.240.0/20`).
- VPS dữ liệu ra Internet để cập nhật qua Cloud NAT, có phí theo giờ và theo lượng dữ liệu (chưa tính vào dự toán).
- Docker tự thêm luật iptables đứng trước UFW, nên giới hạn bằng firewall của VPC và chỉ bind IP nội bộ, không dựa vào UFW.
- MongoDB: tên thành viên replica set mặc định là `mongodb:27017`, VPS ứng dụng không phân giải được tên này. Chuỗi kết nối từ VPS ứng dụng dùng `directConnection=true`, hoặc khởi tạo replica set bằng tên hay IP nội bộ của VPS dữ liệu. Ca tách hai máy chưa chạy thử.

**Sao lưu:** `pg_dump` và `mongodump` chạy hằng ngày trên VPS dữ liệu, tải lên Cloud Storage; snapshot ổ đĩa của hai VPS theo lịch của Compute Engine. Khôi phục từ snapshot và tệp dump: RTO 30–60 phút (GĐ, cần diễn tập).

**Không phải tính sẵn sàng cao (not HA):** mỗi tầng chỉ có một máy. N+1 chống được **một bản bị lỗi** khi máy còn chạy, không chống được lỗi máy hay lỗi zone. VPS ứng dụng hỏng thì mất cổng vào web và API; VPS dữ liệu hỏng thì các nghiệp vụ cần kho dữ liệu ngừng hoặc suy giảm; chấm điểm tại sân vẫn chạy và đồng bộ lại sau. Hai VPS là cách phân bổ tài nguyên, không phải HA; rủi ro một máy mỗi tầng được ghi ở tài liệu [08](08-quyet-dinh-va-gioi-han.md).

**Ánh xạ bản bảo vệ → mục tiêu:**

| | Bản bảo vệ | Mục tiêu |
|---|---|---|
| Máy | 1 VPS `e2-standard-4` + 1 laptop sân | 2 VPS (ứng dụng 8 vCPU / 16 GB, dữ liệu 4 vCPU / 16 GB) + 1 laptop mỗi sân |
| Số bản | Mỗi service 1 | 12 bản (N+1) |
| Cổng vào | nginx + certbot; `app.`, `api.` trên IP tĩnh | Như bản bảo vệ; IP công khai chỉ ở VPS ứng dụng |
| Nhận IPN | Trực tiếp qua `api.` của VPS | Trực tiếp qua `api.` của VPS ứng dụng |
| Dữ liệu | Cùng VPS, mạng Docker nội bộ, không publish cổng | VPS dữ liệu, kết nối qua IP nội bộ của VPC, firewall chỉ nhận từ VPS ứng dụng |
| Sân | 1 laptop | 1 laptop mỗi sân |
| Sao lưu | Dump hằng ngày lên Cloud Storage, snapshot ổ đĩa theo lịch | Snapshot cho hai VPS; dump chạy trên VPS dữ liệu, tải lên Cloud Storage |
| SePay | Sandbox (Test Mode), IPN thật; script giả lập IPN chỉ dùng ở chế độ dự phòng | Production |
| Chi phí | Trừ vào credit dùng thử $300, có hạn 90 ngày tính từ ngày đăng ký | Hai VPS, ổ đĩa, IP công khai, truyền dữ liệu, Cloud NAT, Cloud Storage, Artifact Registry; chưa có tổng chi phí được xác nhận |
