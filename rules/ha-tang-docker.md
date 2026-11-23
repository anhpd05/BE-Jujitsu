# Hạ tầng trên VPS (MongoDB, PostgreSQL, Redis, RabbitMQ) và chuỗi kết nối

`docker-compose.infra.yml` chạy **trên VPS**, cả nhóm dùng chung. Máy dev không chạy compose: `nx serve` kết nối
thẳng tới VPS qua Tailscale. Trên VPS, `DB_BIND_IP` là IP Tailscale của VPS (`tailscale ip -4`) nên các cổng chỉ mở cho
máy trong tailnet. Dưới đây `<IP Tailscale>` là IP đó.

Mọi container trong compose nằm chung network `vijj-nw` (bridge, tên cố định). Container gọi nhau bằng
**tên service** và **cổng trong container** (`postgresdb:5432`, `mongodb:27017`, `redis-scoring:6379`), không dùng IP
(đổi khi container tạo lại) và không dùng `localhost` (trong container là chính nó). Compose khác muốn tham gia thì khai
`networks: { vijj-nw: { external: true } }`. Không dùng `internal: true` vì sẽ chặn các cổng publish ra tailnet.

## Vì sao có hai kiểu chuỗi kết nối Mongo

MongoDB chạy replica set một node `rs0` (để có oplog, dùng được transaction và change stream). Khi client kết nối kiểu
replica set, Mongo tự giới thiệu thành viên là `mongodb:27017` (tên service trong `docker-compose.infra.yml`, đặt ở
`rs.initiate` trong healthcheck). Client sẽ đi tìm theo tên đó. Tên `mongodb` chỉ phân giải được **trong mạng Docker**.

| App chạy ở đâu                              | Hiểu tên `mongodb`? | `MONGO_URL` dùng                                                                          |
| ------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| Máy dev (`nx serve`, Compass) qua Tailscale | Không               | `mongodb://<user>:<pass>@<IP Tailscale>:27019/<db>?authSource=<db>&directConnection=true` |
| Container cùng mạng Docker trên VPS         | Có                  | `mongodb://<user>:<pass>@mongodb:27017/<db>?authSource=<db>&replicaSet=rs0`               |

Khi đưa app vào Docker hoặc lên VPS: **chỉ đổi giá trị `MONGO_URL` trong `.env`, không sửa code.** Code luôn đọc chuỗi
kết nối từ biến môi trường, không ghi cứng host, cổng hay tham số.

## PostgreSQL và pgAdmin

Postgres không có replica set nên chỉ khác host và cổng:

| App chạy ở đâu                      | `DATABASE_URL` dùng                                                   |
| ----------------------------------- | --------------------------------------------------------------------- |
| Máy dev (`nx serve`) qua Tailscale  | `postgresql://<service>_user:<pass>@<IP Tailscale>:5432/<service>_db` |
| Container cùng mạng Docker trên VPS | `postgresql://<service>_user:<pass>@postgresdb:5432/<service>_db`     |

pgAdmin chạy trên VPS, mở `http://<IP Tailscale>:5050`. Khi Register Server điền Host `postgresdb` (tên service), Port
`5432`, không điền `localhost` hay IP Tailscale.

## Redis

Mỗi service một container. `redis-scoring`, `redis-commerce`, `redis-competition` không mật khẩu;
`redis-identity` có mật khẩu (`REDIS_IDENTITY_PASSWORD` trong `.env`) vì giữ phiên đăng nhập. Cổng publish là `1637x`/`16382`,
trong mạng Docker đều là `6379`:

| Service       | Máy dev (`nx serve`) qua Tailscale         | Container cùng mạng Docker trên VPS       | Lưu xuống đĩa                                                     |
| ------------- | ------------------------------------------ | ----------------------------------------- | ----------------------------------------------------------------- |
| `scoring`     | `redis://<IP Tailscale>:16379`             | `redis://redis-scoring:6379`              | AOF `always`, volume `redis_scoring_data`                         |
| `commerce`    | `redis://<IP Tailscale>:16380`             | `redis://redis-commerce:6379`             | Không (mất khi restart là đúng thiết kế)                          |
| `competition` | `redis://<IP Tailscale>:16381`             | `redis://redis-competition:6379`          | Không; dự phòng, chưa dùng                                        |
| `identity`    | `redis://:<mật-khẩu>@<IP Tailscale>:16382` | `redis://:<mật-khẩu>@redis-identity:6379` | AOF `always`, volume `redis_identity_data`; 512mb, `volatile-ttl` |

Mật khẩu `redis-identity` trên VPS sinh riêng trong `/opt/vijj/.env`. Máy dev không chạy Redis local: `nx serve`, smoke
và test của identity đều dùng `redis-identity` trên VPS (`REDIS_URL` trong `apps/identity/.env`). Test có Redis thật
(`login-attempts`, `session`) chạy ở database 14 và 15, app chạy ở database 0 nên test không xóa dữ liệu app. Hai người
chạy test cùng lúc có thể xóa khóa test của nhau (test đỏ ngẫu nhiên): chạy lại là được. Các khóa và dữ liệu: xem
`Insigh/05-redis-identity-cac-khoa-va-du-lieu.md` ở thư mục `BTL-vijj`.

Service chỉ dùng Redis của chính nó. Khi `competition` bắt đầu cần dữ liệu phải còn sau restart: đổi `command` của
`redis-competition` sang AOF và thêm volume như `redis-scoring`.

RedisInsight chỉ bind `127.0.0.1:5540` trên VPS: mở qua SSH tunnel (`ssh -L 5540:127.0.0.1:5540 <vps>`) rồi vào
`http://localhost:5540`. Có sẵn 3 kết nối `redis-scoring`, `redis-commerce`, `redis-competition` cổng `6379` (khai bằng
biến `RI_REDIS_HOST1..3` trong compose), xuất hiện sau khi đồng ý điều khoản ở lần mở đầu. Thêm tay thì cũng điền tên
service và cổng `6379`, không điền `<IP Tailscale>:1637x`. `redis-identity` cố ý không có trong RedisInsight; cần xem thì
thêm tay ở máy dev.

## Dữ liệu test trên VPS

Stack trên VPS là môi trường chung để cả nhóm làm BTL, không có người dùng thật. Vì vậy:

- Smoke test, test tay qua API, thử FE đều chạy thẳng vào DB và Redis trên VPS. Dữ liệu sinh ra **để lại** cho cả nhóm
  xem (vd. user `user<số giây>@gmail.com` của `scripts/identity-smoke.sh`), không xóa sau khi chạy.
- Tài khoản test: `user@gmail.com`, `user1@gmail.com`, `user2@gmail.com`… mật khẩu chung `12345678`, để ai cũng đăng nhập
  vào xem được. Tên, số điện thoại… cũng bịa, không dùng thông tin cá nhân thật.
- Vẫn giữ luật ở `AGENTS.md`: không DROP, TRUNCATE, xóa hàng loạt hay sửa dữ liệu của người khác khi chưa hỏi nhóm.

## RabbitMQ

Một container `rabbitmq:4.4-management`, user ứng dụng lấy từ `RABBITMQ_USER`/`RABBITMQ_PASSWORD` (tạo khi volume
`rabbitmq_data` còn trống; không có user `guest`). Ngưỡng bộ nhớ tuyệt đối 300 MiB ở `docker/rabbitmq/20-memory.conf`.

| App chạy ở đâu                      | `RABBITMQ_URL` dùng                        |
| ----------------------------------- | ------------------------------------------ |
| Máy dev (`nx serve`) qua Tailscale  | `amqp://<user>:<pass>@<IP Tailscale>:5672` |
| Container cùng mạng Docker trên VPS | `amqp://<user>:<pass>@rabbitmq:5672`       |

Trang quản trị `http://<IP Tailscale>:15672` đăng nhập bằng chính user đó.

Queue do **app tự khai** (`assertQueue`), broker không khai sẵn. Quy ước hiện tại:
quorum queue durable, tin `persistent: true`, publisher confirm, ack thủ công sau commit. Khai lại một queue đã có
với tham số khác (vd. đổi `x-delivery-limit`) bị `PRECONDITION_FAILED`: xóa queue ở trang quản trị rồi chạy lại app.

**Thử lại có giới hạn rồi vào DLQ** (đã thử trên 4.4.0): queue khai `x-queue-type: quorum`, `x-delivery-limit: 3`,
`x-dead-letter-exchange: ""`, `x-dead-letter-routing-key: <queue>.dlq`.

| Lỗi khi xử lý                                  | Gọi                               | Kết quả đo                                               |
| ---------------------------------------------- | --------------------------------- | -------------------------------------------------------- |
| Hạ tầng (thử lại)                              | `channel.reject(msg, true)`       | Giao 4 lần (1 + 3 lần thử lại) rồi vào DLQ               |
| Nghiệp vụ vĩnh viễn                            | `channel.nack(msg, false, false)` | Vào DLQ ngay, giao 1 lần                                 |
| **Sai:** hạ tầng bằng `nack(msg, false, true)` |                                   | Giao lại **855 lần trong 3 giây**, không bao giờ vào DLQ |

Từ RabbitMQ 4.3, `nack` requeue không tăng `delivery-count` nên không tính vào `x-delivery-limit`; chỉ `reject` (hoặc
channel bị đứt khi còn tin chưa ack) mới tính ([tài liệu quorum queue](https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling)).

## Checklist khi đưa app vào Docker trên VPS

- [ ] `MONGO_URL` của từng service đổi sang dạng `@mongodb:27017/...&replicaSet=rs0`; bỏ `directConnection=true`
- [ ] Cổng `27017` bên trong container, không dùng `27019` (cổng `27019` chỉ là cổng publish cho máy dev)
- [ ] Đổi tên service `mongodb` thì sửa luôn `host` trong `rs.initiate` của healthcheck và mọi `MONGO_URL`
- [ ] `REDIS_URL` của từng service đổi `<IP Tailscale>:<16379|16380|16381|16382>` thành
      `redis-<service>:6379` (`redis-scoring`, `redis-commerce`, `redis-competition`, `redis-identity`)
- [ ] `.env` có `REDIS_IDENTITY_PASSWORD` (chỉ chữ và số): thiếu thì `docker compose` dừng ngay cho MỌI service
- [ ] `DATABASE_URL` của từng service đổi host `<IP Tailscale>` thành `postgresdb`
- [ ] `RABBITMQ_URL` đổi `<IP Tailscale>:5672` thành `rabbitmq:5672`
- [ ] Mọi cổng chỉ bind `DB_BIND_IP` (IP Tailscale), không bao giờ `0.0.0.0`: `redis-scoring`, `redis-commerce`,
      `redis-competition` **cố ý không có mật khẩu**, lộ ra Internet là ai cũng đọc ghi được; `redis-identity` có mật khẩu
      nhưng cũng không mở ra Internet
- [ ] App dùng user riêng của service (`scoring_user`, ...), không dùng `root`; `authSource` là database chứa user đó
- [ ] `.env` chứa mật khẩu DB chung: không commit, không gửi qua kênh công khai

## Deploy BE lên VPS bằng Coolify

Push lên `main` là tự lên VPS, không ai bấm tay. Code hỏng không bao giờ lên server:

```text
① push main → job "main" (format, lint, test, build, typecheck)      .github/workflows/ci.yml
               │ đỏ → "images", "deploy" bị skipped → VPS giữ bản cũ
② job "images": build 5 image từ Dockerfile, đẩy lên GHCR           Dockerfile (--build-arg APP=<service>)
               ghcr.io/anhpd05/be-jujitsu-<service>:latest  và  :<mã commit>
③ job "deploy": POST Deploy webhook của Coolify kèm token           secrets COOLIFY_WEBHOOK, COOLIFY_TOKEN
④ Coolify đọc docker-compose.apps.yml từ GitHub, kéo 5 image :latest, thay container (gián đoạn ~3 giây)
⑤ https://api.anhpddev.com (và api.aixstar.bond tới khi FE chuyển xong) → coolify-proxy (Traefik, HTTPS Let's Encrypt) → gateway:3000
```

- Trang quản trị: `https://coolify.aixstar.bond` → Projects `vijj` → `production` → resource `be-jujitsu`: xem log từng
  service (Logs), lịch sử deploy (Deployments), biến môi trường, domain. Đăng ký đã tắt, admin bật 2FA; thêm thành viên
  bằng lời mời trong Team.
- Image build trên GitHub Actions, **không build trên VPS**. Resource dùng Build Pack **Docker Compose** (không phải
  Dockerfile), **Auto deploy: Manual deployments only**: chỉ job `deploy` hoặc nút Deploy kích hoạt.
- Nút **Deploy** trên Coolify chỉ chạy lại image `:latest` đang có, không đưa code mới lên. Dùng khi đổi biến môi trường,
  domain trong Coolify.
- Container app vào mạng `default` của Coolify (Traefik gọi gateway) và `vijj-nw` (gọi DB bằng tên service, xem đầu
  file). Gateway không vào `vijj-nw`. Không container app nào publish cổng ra VPS; chỉ Traefik mở 80/443.
- Gateway gọi service bằng tên service trong mạng `default`: `IDENTITY_URL=http://identity:3001`,
  `COMPETITION_URL=http://competition:3002`, `COMMERCE_URL=http://commerce:3004`,
  `JWKS_URL=http://identity:3001/api/.well-known/jwks.json`, `CORS_ORIGINS` (web được gọi API kèm cookie, không có `/`
  cuối) ghi thẳng trong compose (không phải bí mật, không điền Coolify). Healthcheck gateway gọi `/api/health`. Sau deploy
  kiểm `https://api.anhpddev.com/api/health` và trang `https://api.anhpddev.com/api/docs`.
- `TRUST_PROXY_HOPS` = số proxy của mình đứng trước app, để app đọc IP thật của người dùng từ `X-Forwarded-For` (khóa
  đăng nhập theo email + IP của identity cần IP này). VPS: gateway `1` (Traefik), identity `2` (Traefik + gateway); máy
  dev: gateway `0`, identity `1`. **Thêm một lớp proxy (ví dụ bật proxy Cloudflare) thì tăng số ở cả gateway lẫn
  identity.** Không đặt `true`: khi đó app tin IP client tự ghi. Identity không publish cổng, chỉ nhận request qua gateway;
  có đường vào ngắn hơn (bỏ qua gateway) thì số này sai.
- `init: true` cho mọi service: `node` là tiến trình số 1 thì bỏ qua SIGTERM, Docker chờ 30 giây/container rồi mới
  giết; có `init` thì gỡ container cũ trong ~1 giây.

**Biến môi trường:** giá trị thật điền trong Coolify → Environment Variables, **không** ghi vào git. Compose chỉ có chỗ
trống `${TÊN:?}` (bắt buộc). Biến cần điền trong Coolify:

| Biến trong Coolify                | Giá trị                                                                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IDENTITY_DATABASE_URL`           | `postgresql://identity_user:<IDENTITY_DB_PASSWORD trong /opt/vijj/.env>@postgresdb:5432/identity_db`                                                                              |
| `IDENTITY_REDIS_URL`              | `redis://:<REDIS_IDENTITY_PASSWORD trong /opt/vijj/.env>@redis-identity:6379`                                                                                                     |
| `IDENTITY_REFRESH_TOKEN_HMAC_KEY` | 64 ký tự hex sinh riêng cho VPS (`openssl rand -hex 32`), khác khóa máy dev                                                                                                       |
| `COMPETITION_DATABASE_URL`        | `postgresql://competition_user:<COMPETITION_DB_PASSWORD trong /opt/vijj/.env>@postgresdb:5432/competition_db`                                                                     |
| `COMPETITION_MONGO_URL`           | `mongodb://competition_content_user:<COMPETITION_CONTENT_DB_PASSWORD trong /opt/vijj/.env>@mongodb:27017/competition_content_db?authSource=competition_content_db&replicaSet=rs0` |
| `COMPETITION_REDIS_URL`           | `redis://redis-competition:6379` (không mật khẩu; `16381` chỉ là cổng publish cho máy dev qua Tailscale)                                                                          |

Competition ghi thẳng trong compose: `JWKS_URL`.
`LOG_REQUEST_BODY` mặc định `true`; muốn tắt thì thêm `LOG_REQUEST_BODY=false` trong Coolify.

Đường dẫn khóa JWT ghi thẳng trong compose (`/run/keys/jwt-private.pem`, `/run/keys/jwt-public.pem`); cặp khóa sinh riêng
cho VPS ở `/opt/vijj/keys/identity/` (bind mount read-only vào `/run/keys`, không đưa vào image), user `node` (uid 1000)
phải đọc được. Sinh một lần trên VPS trước khi push code identity đọc khóa:

```bash
sudo mkdir -p /opt/vijj/keys/identity && cd /opt/vijj/keys/identity
sudo openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt-private.pem
sudo openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
sudo chown 1000:1000 jwt-*.pem && sudo chmod 400 jwt-private.pem && sudo chmod 444 jwt-public.pem
```

Thêm biến cho service: thêm `${TÊN:?}` vào `docker-compose.apps.yml` **và** điền giá trị trong Coolify **trước khi** push;
thiếu thì deploy báo `required variable ... is missing a value`.

Biến dùng chung cho mọi service nằm ở khối `x-common-env` đầu `docker-compose.apps.yml` (`TZ: Asia/Ho_Chi_Minh` để log hiện
giờ Việt Nam, `NO_COLOR: '1'` để log trên Coolify không có mã màu). Thêm service mới thì ghi `<<: *common-env` làm dòng đầu
của `environment`.

**Rollback:**

- Thường dùng: `git revert <commit hỏng>` rồi push. CI build lại code cũ và tự deploy.
- Cần đúng image cũ: trong `docker-compose.apps.yml` đổi `:latest` của service thành `:<mã commit đầy đủ>` (xem tag ở
  repo → Packages), push; xong thì đổi lại `:latest`.

**Khóa và hạn dùng** (ghi lịch đổi trước khi hết hạn):

| Khóa                                                          | Nằm ở                                                                                             | Hết hạn thì                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `COOLIFY_TOKEN` (chỉ quyền deploy, chỉ resource `be-jujitsu`) | Coolify → Keys & Tokens → API Tokens; dán vào repo → Settings → Secrets and variables → Actions   | Job `deploy` đỏ `401`; tạo token mới, cập nhật secret                                                         |
| `COOLIFY_WEBHOOK` (không phải bí mật, chỉ là địa chỉ)         | Coolify → resource → Webhooks → Deploy webhook URL; cùng chỗ secret ở trên                        | —                                                                                                             |
| Deploy Key (read-only)                                        | Coolify → Private Keys; repo → Settings → Deploy keys                                             | Không hết hạn                                                                                                 |
| Token GHCR classic, chỉ `read:packages`                       | Tài khoản `anhpd05` → Developer settings → Tokens (classic); `/root/.docker/config.json` trên VPS | Deploy trên Coolify báo `denied`; tạo token mới, chạy lại `sudo docker login ghcr.io` bằng `--password-stdin` |

`/data/coolify/source/.env` (chứa `APP_KEY` giải mã dữ liệu Coolify) đã sao lưu ngoài VPS; mất nó thì không khôi phục
được Coolify khi cài lại.

## Lỗi hay gặp

| Triệu chứng                                                                                       | Nguyên nhân                                                                                                                                   |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `getaddrinfo ENOTFOUND mongodb` khi chạy trên máy dev                                             | Thiếu `directConnection=true`                                                                                                                 |
| `Transaction numbers are only allowed on a replica set member`                                    | Mongo chưa chạy replica set (thiếu `--replSet` hoặc chưa `rs.initiate`)                                                                       |
| `Authentication failed`                                                                           | Sai `authSource`, hoặc volume khởi tạo bằng mật khẩu cũ (`MONGO_INITDB_*` và script init chỉ chạy khi volume trống)                           |
| `$'\r': command not found` trong log init Postgres                                                | File `.sh` bị đổi sang CRLF; `.gitattributes` ép `*.sh` dùng LF, chạy `git add --renormalize .`                                               |
| Đổi mật khẩu trong `.env` nhưng đăng nhập Postgres/pgAdmin vẫn đòi mật khẩu cũ                    | Script init và `PGADMIN_DEFAULT_*` chỉ chạy khi volume trống; đổi bằng lệnh hoặc `down -v` (mất dữ liệu)                                      |
| `Bind for <IP>:<cổng> failed` / `Only one usage of each socket address` khi chạy compose trên VPS | Cổng đã bị chương trình khác chiếm, hoặc `DB_BIND_IP` sai (Tailscale chưa chạy). Đổi cổng phía ngoài trong `ports:`, giữ cổng trong container |
| `ETIMEDOUT` / `connect timeout` tới `<IP Tailscale>` khi `nx serve`                               | Máy dev chưa bật Tailscale hoặc chưa vào tailnet của nhóm                                                                                     |
| RedisInsight không có sẵn 3 kết nối                                                               | Chưa đồng ý điều khoản (EULA) lần đầu; đồng ý rồi tải lại trang                                                                               |
| Tin lỗi hạ tầng bị giao lại liên tục, không vào DLQ                                               | Consumer gọi `nack(msg, false, true)`; đổi sang `reject(msg, true)` (xem mục RabbitMQ)                                                        |
| `ACCESS_REFUSED` khi kết nối RabbitMQ                                                             | Sai user/mật khẩu, hoặc volume tạo bằng mật khẩu cũ (`RABBITMQ_DEFAULT_*` chỉ chạy khi volume trống)                                          |
| `PRECONDITION_FAILED - inequivalent arg`                                                          | Queue đã có với tham số khác; xóa queue rồi khai lại                                                                                          |
| `docker login ghcr.io` báo `denied: denied`                                                       | Dán mật khẩu tài khoản hoặc token fine-grained; GHCR chỉ nhận token **classic** có `read:packages`                                            |
| Coolify tự chọn Build Pack `Dockerfile` khi tạo resource                                          | Smart Scan thấy file `Dockerfile`; đổi sang **Docker Compose**, location `/docker-compose.apps.yml`                                           |
| Coolify `Invalid URL: https://https://api...` khi thêm domain                                     | Giao diện có ô Protocol riêng; ô Domain chỉ ghi `api.aixstar.bond`                                                                            |
| Deploy: `Removing old containers` mất ~2 phút                                                     | Service thiếu `init: true`; container cũ (tạo trước khi thêm) vẫn chậm một lần cuối                                                           |
| `gcloud compute scp` trên Windows báo `unable to identify ~/...`                                  | `pscp` không hiểu `~`; viết `vijj-be:<tên-file>` (tính từ thư mục home)                                                                       |
