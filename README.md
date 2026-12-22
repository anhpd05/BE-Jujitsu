# ViJJ Backend

Backend microservice của **ViJJ**: nền tảng quản lý, chấm điểm giải đấu Jujitsu và hệ sinh thái người hâm mộ.

**Bài tập lớn cuối kỳ — Lập trình Web nâng cao:** [Báo cáo BTL](https://github.com/anhpd05/BaseWeb-Jujitsu/blob/master/docs/bao-cao-btl.md) · [Yêu cầu kỹ thuật](https://github.com/anhpd05/BaseWeb-Jujitsu/blob/master/docs/yeu-cau-ky-thuat.md) · [Kiểm thử và hiệu năng](https://github.com/anhpd05/BaseWeb-Jujitsu/blob/master/docs/kiem-thu-va-hieu-nang.md)

![Kiến trúc tổng thể ViJJ](Docs/images/kien-truc-tong-the.png)

_Sơ đồ container của kiến trúc production. Nét liền: gọi đồng bộ; nét đứt: sự kiện bất đồng bộ; nét đậm: sao lưu._

## Tổng quan

ViJJ phục vụ hai nhóm người dùng trên cùng một nền tảng:

| Phân hệ                     | Người dùng                                   | Chức năng chính                                                                                   |
| --------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Vận hành giải đấu (B2B)     | Ban tổ chức, trọng tài, giám định, nhân viên | Quản lý giải, vận động viên, sơ đồ nhánh, lịch thi đấu; chấm điểm tại sân; chốt kết quả, xếp hạng |
| Ứng dụng người hâm mộ (B2C) | Người hâm mộ                                 | Xem lịch, sơ đồ, điểm trực tiếp; mua vé, mua hàng (thanh toán SePay); tin tức, video              |

Các bài toán kỹ thuật trọng tâm của thiết kế (phần đã làm trong BTL: mục [Trạng thái](#trạng-thái)):

- **Chấm điểm không phụ thuộc Internet.** Tablet chấm điểm kết nối máy chủ tại sân qua LAN. Máy chủ sân lưu thao tác
  vào hàng đợi cục bộ và đồng bộ lên cloud khi có mạng, nên mất kết nối không làm mất điểm.
- **Phát điểm trực tiếp cho hàng nghìn người xem** qua WebSocket, tách biệt với luồng ghi điểm.
- **Mở bán vé đồng loạt không bán vượt số chỗ** (thiết kế, chưa làm). Giữ chỗ có thẩm quyền trong PostgreSQL, chặn sớm bằng Redis, giới hạn
  tần suất tại nginx; webhook thanh toán xử lý idempotent và có đối soát định kỳ.

## Năng lực thiết kế

| Chỉ số                            | Giá trị                                                         |
| --------------------------------- | --------------------------------------------------------------- |
| Tài khoản                         | ~800.000                                                        |
| Người dùng đồng thời lúc cao điểm | 16.000                                                          |
| Kết nối xem điểm trực tiếp        | 12.000                                                          |
| Lưu lượng đọc lịch, kết quả       | ~1.070 req/s tại nginx; ~210 req/s tới service nhờ cache 5 s    |
| Mở bán vé                         | ~2.000 req/s tại nginx; tối đa 400 req/s vào service thanh toán |
| Chấm điểm                         | 16 thao tác/s mỗi giải (4 thảm × 4 giám định)                   |

Số bản chạy theo mô hình **N+1** (12 instance): `gateway` 2, `identity` 2, `competition` 2, `commerce` 2,
`scoring` live 3, `scoring` writer 1. Các chỉ số là ước tính thiết kế cho production, chưa đo bằng load test.

## Kiến trúc

Bốn service nghiệp vụ chia theo bounded context, đứng sau nginx và API Gateway. Mỗi service sở hữu kho dữ liệu riêng.

| Service       | Cổng                                    | Trách nhiệm                                                                                                                       | Lưu trữ                                                        |
| ------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `gateway`     | 3000                                    | Điểm vào duy nhất của API: xác thực JWT, proxy HTTP, timeout 10 s. Không chứa nghiệp vụ. Rate limit để ở nginx (production)       | —                                                              |
| `identity`    | 3001                                    | Tài khoản, vai trò, phân quyền, cấp JWT RS256, công bố JWKS (`/api/.well-known/jwks.json`), giữ phiên đăng nhập, chặn dò mật khẩu | PostgreSQL `identity_db`, Redis `redis-identity` (có mật khẩu) |
| `competition` | 3002, TCP 4002                          | Giải đấu, vận động viên, sơ đồ nhánh, lịch, kết quả chính thức, nội dung                                                          | PostgreSQL `competition_db`, MongoDB `competition_content_db`  |
| `scoring`     | writer 3005, live 3003, venue (tại sân) | Ghi điểm (writer) và chấm điểm offline tại sân (`scoring-venue`, Socket.IO); vai phát điểm trực tiếp chưa làm                     | MongoDB `scoring_db`; venue: Redis cục bộ                      |
| `commerce`    | 3004                                    | Cửa hàng: sản phẩm, giỏ, đơn hàng (Idempotency-Key), thanh toán SePay, hủy đơn hết hạn, hoàn tiền                                 | PostgreSQL `commerce_db`, Redis                                |

Giao tiếp giữa service là một danh sách đóng (S2, E2 có trong thiết kế, chưa làm vì phụ thuộc bán vé):

| Mã  | Kiểu                           | Hướng                                  | Mục đích                                     |
| --- | ------------------------------ | -------------------------------------- | -------------------------------------------- |
| S1  | TCP, đồng bộ (3 s)             | scoring writer → competition           | Mở trận, hủy lần mở trận                     |
| S2  | TCP, đồng bộ (3 s)             | commerce → competition                 | Truy vấn trạng thái ngày thi đấu (chưa làm)  |
| E1  | RabbitMQ                       | scoring → competition                  | Trận đã chốt kết quả                         |
| E2  | RabbitMQ, transactional outbox | competition → commerce                 | Ngày thi đấu bị hủy hoặc đổi lịch (chưa làm) |
| V   | HTTPS                          | máy chủ sân → gateway → scoring writer | Đồng bộ thao tác chấm điểm                   |
| W1  | Webhook                        | SePay → gateway → commerce             | Thông báo thanh toán (IPN)                   |

Nguyên tắc thiết kế:

- Không truy vấn chéo cơ sở dữ liệu giữa các service.
- Mọi lời gọi ra ngoài service đều có timeout; chỉ retry ở một tầng.
- Luồng nhiều bước có bước bù trừ hoặc trạng thái chờ (mở trận, đặt đơn).

### Gọi giữa service tin cậy (đã làm)

| Chỗ                                  | Timeout             | Lỗi trả về                                                                                                         | Retry                                                                                                                                      |
| ------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| gateway → service                    | 10 s                | service tắt 503 `SERVICE_UNAVAILABLE`, quá giờ 504 `GATEWAY_TIMEOUT`; lỗi 4xx của service chuyển nguyên            | không                                                                                                                                      |
| scoring → competition (S1, TCP)      | 3 s                 | 504 `COMPETITION_TIMEOUT`, 503 `COMPETITION_UNAVAILABLE`, 503 `COMPETITION_CIRCUIT_OPEN`; 4xx nghiệp vụ giữ nguyên | không                                                                                                                                      |
| scoring → competition (E1, RabbitMQ) | xác nhận broker 5 s | 503 `BROKER_UNAVAILABLE`                                                                                           | broker giao lại tối đa 3 lần rồi đưa vào `competition.match-finished.dlq`; consumer idempotent                                             |
| laptop sân → gateway                 | —                   | —                                                                                                                  | **tầng retry duy nhất**: outbox gửi lại khi 5xx, 408, 429 hoặc mất mạng (lùi dần 1–15 s), dừng khi 4xx khác; lệnh idempotent theo `openId` |

- **Circuit breaker S1**: 5 lần liên tiếp 503/504 thì mở mạch 10 s, trả 503 ngay không gọi competition; hết 10 s cho một
  lượt thử (`apps/scoring/src/common/circuit-breaker.ts`). Tắt bằng `S1_CIRCUIT_BREAKER=false` chỉ để đo so sánh.
- **Hoàn tác khi mở trận**: S1 (competition đánh dấu trận đang đấu) rồi ghi Mongo; Mongo lỗi thì gọi hủy S1 cùng
  `openId` (thứ tự ngược) rồi trả 5xx để sân gửi lại.
- **Đặt đơn**: đơn tạo ở `PENDING_PAYMENT`, giữ hàng 15 phút; job mỗi phút hỏi lại SePay trước khi hủy đơn hết hạn và
  trả hàng về kho.
- Địa chỉ service lấy từ biến môi trường (`*_URL`, `COMPETITION_TCP_HOST`); mỗi service có `GET /health`.
- Số liệu thử lỗi (tắt và treo competition, trước/sau breaker): [Docs/thu-nghiem-loi.md](Docs/thu-nghiem-loi.md).

## Tech stack

| Thành phần         | Công nghệ                                                                        |
| ------------------ | -------------------------------------------------------------------------------- |
| Runtime, framework | Node.js 24, TypeScript, NestJS 11                                                |
| Monorepo           | Nx 24, npm workspaces                                                            |
| Cơ sở dữ liệu      | PostgreSQL 17 (TypeORM), MongoDB 8 (Mongoose)                                    |
| Cache, realtime    | Redis 7.4, Socket.IO                                                             |
| Message broker     | RabbitMQ 4.4                                                                     |
| Giao tiếp đồng bộ  | NestJS TCP transport                                                             |
| Xác thực           | JWT RS256 + JWKS, refresh token HMAC xoay vòng, phiên giữ trong `redis-identity` |
| Thanh toán         | SePay                                                                            |
| Edge               | nginx, certbot (HTTPS, cache, rate limit)                                        |
| Hạ tầng            | Docker Compose, Google Cloud (asia-southeast1)                                   |

Client (Web quản trị Next.js, ứng dụng người hâm mộ, ứng dụng chấm điểm) nằm ở repository riêng.

## Triển khai

| Môi trường | Cấu hình                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| Staging    | 1 VPS 4 vCPU / 16 GB, mỗi service 1 instance, `docker compose up -d`                                       |
| Production | VPS ứng dụng 8 vCPU / 16 GB và VPS dữ liệu 4 vCPU / 16 GB trong cùng VPC; lớp dữ liệu không mở ra Internet |
| Tại sân    | Máy chủ sân chạy `scoring-venue` và Redis cục bộ, kết nối tablet qua LAN                                   |

Sao lưu PostgreSQL và MongoDB hằng ngày lên Cloud Storage.

## Chạy cả hệ thống bằng một lệnh (máy local, bản bảo vệ)

Chỉ cần Docker (Docker Desktop hoặc Docker Engine có Compose v2). Không cần Node, Tailscale hay VPS.

```bash
docker compose up --build        # lần đầu build 5 image mất vài phút
```

Lần đầu `up --build` build 5 image song song, cần Docker được cấp ≥ 4 GB RAM (Docker Desktop → Settings → Resources).
Máy ít RAM hơn thì build lần lượt rồi mới bật: `docker compose build identity`, lặp lại với `competition`, `commerce`,
`scoring`, `gateway`, sau đó `docker compose up -d`. Chạy (không build) cả hệ thống dùng khoảng 0,8 GB.

| Thành phần                      | Địa chỉ                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| API Gateway (điểm vào duy nhất) | `http://localhost:3100` (đổi bằng biến `GATEWAY_PORT`)                                                                        |
| Swagger cả hệ thống             | `http://localhost:3100/api/docs`                                                                                              |
| Health                          | `GET /api/health` (gateway), `/api/identity/health`, `/api/competition/health`, `/api/commerce/health`, `/api/scoring/health` |
| Trang quản trị RabbitMQ         | `http://localhost:15672` (`vijj` / `local_rabbit_pw`), xem queue `competition.match-finished` và `.dlq`                       |
| Tài khoản SUPER_ADMIN seed      | `admin@vijj.local` / `Admin@12345` (đổi bằng `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`)                           |

Mỗi service có Dockerfile riêng ở `apps/<service>/Dockerfile` (build từ thư mục gốc:
`docker build -f apps/identity/Dockerfile .`); `node scripts/check-dockerfiles.mjs` kiểm 6 file không lệch nhau.

File `docker-compose.yml` chạy PostgreSQL, MongoDB (replica set), Redis, RabbitMQ, 4 service nghiệp vụ và gateway. Mỗi
service tự chạy migration trước khi khởi động; container `keys-init` sinh khóa ký JWT một lần vào volume. Chỉ gateway mở
cổng ra máy host. Mật khẩu trong file chỉ dùng cho máy local.

```bash
docker compose ps                     # trạng thái, cột STATUS phải là healthy
docker compose stop competition       # demo lỗi: tắt một service, gateway/scoring trả 503
docker compose start competition
node scripts/fault-test.mjs "tên lượt" # đo mã trả về, p50/p95 của luồng mở trận; kết quả ở Docs/thu-nghiem-loi.md
docker compose down                   # tắt, giữ dữ liệu; thêm -v để xóa sạch
```

`scoring-venue` (laptop sân) không nằm trong file này, chạy riêng theo [Docs/api-scoring-venue.md](Docs/api-scoring-venue.md).
`docker-compose.infra.yml` và `docker-compose.apps.yml` là cấu hình VPS (Coolify), không dùng ở máy local.

## Bắt đầu (phát triển)

Yêu cầu: Node.js 24.11+, npm 10+, Tailscale (vào được VPS của nhóm).

```bash
cp apps/identity/.env.example apps/identity/.env   # điền chuỗi kết nối DB, Redis trên VPS (file .env không commit)
npm install
npx nx serve identity                         # build và chạy một service
npx nx run-many -t serve -p identity gateway  # chạy nhiều service
npx nx graph                                  # đồ thị phụ thuộc giữa các project
```

Mọi lệnh `npx nx ...` chạy trong thư mục `BE-Jujitsu/` (nơi có `nx.json`), ví dụ `D:\ClaudeCGV\BTL-vijj\BE-Jujitsu`.
Chạy ở thư mục cha `BTL-vijj/` sẽ báo `The current directory isn't part of an Nx workspace`: `cd BE-Jujitsu` rồi chạy lại.

Máy dev không chạy DB, Redis local: chạy service, smoke và test đều nối thẳng tới hạ tầng trên VPS qua Tailscale
(`docker-compose.infra.yml` chạy trên VPS). Dữ liệu test để lại cho cả nhóm xem; tài khoản test `user@gmail.com`,
`user1@gmail.com`… mật khẩu `12345678`.

Đổi schema DB (thêm bảng, cột): sửa entity rồi để TypeORM sinh migration, không sửa tay trên DB. Các bước:

```bash
npx nx run identity:migrate                                      # pull xong chạy trước, DB chung có đủ migration
npx nx run identity:migration-generate --name=AddTickets         # sửa entity xong: sinh file migration
npx nx test identity --skip-nx-cache                             # chạy migration lên identity_test, kiểm entity khớp DB
```

Kiểm tra trước khi gửi thay đổi:

```bash
npx nx sync:check
npx nx run-many -t lint test build typecheck
```

## Tài liệu API (Swagger) và gateway

Tệp OpenAPI của từng service nằm ở `openapi/` (`identity.json`, `competition.json`, `commerce.json`, `scoring.json`),
xuất từ spec service tự sinh. Đổi route thì xuất lại khi hệ thống đang chạy: `node scripts/export-openapi.mjs`.
Lỗi nghiệp vụ (4xx) của endpoint khai bằng `@ApiResponse` ngay trên route, ví dụ đặt đơn trả 409 `OUT_OF_STOCK`.

Postman: `postman/ViJJ.postman_collection.json` (20 request qua gateway, mỗi request có test) và environment
`postman/local.postman_environment.json`. Gồm ca thành công và lỗi nghiệp vụ: trùng email 409, sai mật khẩu 401, trùng
tên CLB 409, thiếu `Idempotency-Key` 400, giỏ trống 400, vượt tồn kho 409, gửi lại cùng key trả đơn cũ, token sai bị
gateway chặn 401. Mỗi lần chạy tự tạo dữ liệu mới, chạy lại nhiều lần được:

```bash
docker compose up -d
npx newman run postman/ViJJ.postman_collection.json -e postman/local.postman_environment.json
```

Một trang xem API của cả dự án, có ô chọn service (identity, competition, commerce, scoring):

| Chạy ở đâu                                                                    | Địa chỉ                             |
| ----------------------------------------------------------------------------- | ----------------------------------- |
| Máy dev (`npx nx run-many -t serve -p gateway identity competition commerce`) | `http://localhost:3100/api/docs`    |
| VPS                                                                           | `https://api.anhpddev.com/api/docs` |

Bấm **Authorize**, dán access token một lần: "Try it out" của mọi route gửi kèm `Authorization: Bearer <token>`.

Cơ chế:

- Mỗi service gọi `setupSwagger(app, '<service>')` (`libs/configuration/src/lib/swagger.ts`) sau `setGlobalPrefix`. Hàm này
  quét controller/DTO của chính service và mở `/<prefix>/docs-json`. Thêm route thì tài liệu tự có; chỉ thêm
  `@ApiResponse` khi route có lỗi nghiệp vụ 4xx cần nêu.
- Gateway chuyển `/api/<service>/**` sang service đó (mục "Gateway" bên dưới). Trang `/api/docs` của gateway tải
  `docs-json` từng service qua chính proxy này.

Quy ước để tài liệu đủ thông tin (plugin `@nestjs/swagger/plugin` bật trong `webpack.config.js` của từng service):

- DTO là **class** trong file `*.dto.ts` (entity `*.entity.ts`), controller trong `*.controller.ts`; sai đuôi tên thì body
  hiện trống. Comment `/** ... */` trên route và field thành mô tả.
- Service đặt prefix `api/<service>` (competition, commerce đã làm). Identity còn prefix `api` nên gateway tạm bỏ
  `/identity` khỏi path (cờ `stripName` trong `apps/gateway/src/features/proxy/services.ts`); đổi prefix identity thì xóa cờ.
- Thêm service mới vào gateway: 1 mục trong `SERVICE_ROUTES`, biến `<SERVICE>_URL` trong `config/env.validation.ts` của
  gateway và trong compose; trong service gọi `setupSwagger`, bật plugin và đặt `"emitDeclarationOnly": false` trong
  `tsconfig.app.json` (thiếu thì build báo `TypeScript emitted no output`).

## Gateway

Điểm vào duy nhất của API (`apps/gateway`). Không có nghiệp vụ, không đọc body, không kiểm quyền (quyền do guard của từng
service kiểm). Mỗi request đi qua các bước theo thứ tự (`apps/gateway/src/main.ts`):

| Bước | Việc                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| 1    | Sinh mã request mới (`x-request-id`, bỏ mã client gửi), gửi xuống service và trả về FE; ghi log Start        |
| 2    | CORS: chỉ origin trong `CORS_ORIGINS`, cho gửi cookie; preflight `OPTIONS` trả 204 tại gateway               |
| 3    | Có `Authorization` thì kiểm chữ ký JWT bằng JWKS của identity: sai, hết hạn → 401; không tải được JWKS → 503 |
| 4    | Xóa header `x-user-*` của client, chuyển `/api/<service>/**` sang service, thêm `X-Forwarded-For/Proto/Host` |
| 5    | Trả nguyên response của service (kể cả `Set-Cookie`), bỏ `X-Powered-By`; ghi log End khi gửi xong            |

- Lỗi do gateway tự trả có dạng `{ statusCode, code, message, requestId, service: 'gateway' }`: 401 `UNAUTHORIZED`,
  404 `NOT_FOUND`, 503 `SERVICE_UNAVAILABLE` (service tắt), 504 `GATEWAY_TIMEOUT` (service chưa trả header nào sau
  10 giây; service đã bắt đầu trả rồi treo thì gateway chỉ đóng kết nối). Lỗi của service chuyển nguyên.
- Log: mỗi request một cặp dòng `→ METHOD path ip=... [mã]` và `← status METHOD path <nơi trả lời> <ms>ms user=... [mã]`;
  5xx là `error`, 4xx là `warn`. FE báo lỗi kèm `requestId` thì tìm đúng cặp dòng đó trong log Coolify. Không log
  `/api/health`, `OPTIONS`, body, query.
- Biến môi trường: `apps/gateway/.env.example` (chép thành `apps/gateway/.env` khi chạy máy dev, cổng 3100 vì FE dùng
  3000). Thiếu biến nào thì gateway không khởi động và log ghi tên biến. Trên VPS ghi thẳng trong `docker-compose.apps.yml`.
- `TRUST_PROXY_HOPS` (gateway và identity): số proxy đứng trước app.

## Cấu trúc repository

```text
BE-Jujitsu/
├── apps/      service NestJS: gateway, identity, competition, commerce, scoring, scoring-venue
├── libs/      thư viện dùng chung: constants, contracts, configuration, guards, decorators,
│              interceptors, middlewares, utils, messaging
├── docker/    script khởi tạo MongoDB, PostgreSQL (chạy khi volume còn trống)
├── openapi/   tệp OpenAPI xuất từ từng service
├── postman/   collection và environment Postman
├── scripts/   seed dữ liệu demo, smoke test, xuất OpenAPI, thử lỗi
└── Docs/      tài liệu API từng service, thử nghiệm lỗi, Nx workspace, hình ảnh
```

Thư viện được import theo từng file, ví dụ `import { X } from '@org/configuration/tcp.config'`.

## Trạng thái

Đã hoàn thành toàn bộ phạm vi BTL, chạy trên VPS:

- **gateway**: điểm vào duy nhất, kiểm JWT, proxy tới identity, competition, commerce, scoring; Swagger chung `/api/docs`.
- **identity**: đăng ký, đăng nhập, JWT RS256 + JWKS, phiên Redis; tài khoản nội bộ, người dùng, vai trò, phân quyền,
  nhiệm vụ.
- **competition**: CLB, VĐV, loại hình, giải, hạng mục, đăng ký, sơ đồ thi đấu, trận và kết quả chính thức, lịch theo
  sàn, cân, huy chương và điều chỉnh huy chương, trọng tài và phân công, video, thông báo (gửi đẩy FCM), nhánh PRO,
  tải ảnh lên Cloudinary, route công khai cho fan (giải, hạng mục, lịch, sơ đồ, kết quả, hồ sơ VĐV).
- **commerce**: cửa hàng (sản phẩm, giỏ hàng, đơn hàng), bán vé theo buổi (giữ chỗ 15 phút, mã QR, soát vé), thanh toán
  SePay (IPN, giữ hàng 15 phút, hoàn tiền).
- **scoring** (vai writer): kênh V cho laptop sân, mở trận qua S1, chốt kết quả qua E1, tra phiếu điểm cho CMS.
- **scoring-venue**: chấm điểm tại sân qua LAN (Socket.IO, Redis, đồng hồ, PIN), đồng bộ lên cloud khi có mạng.

Hướng mở rộng (có trong thiết kế ở các mục trên, chưa làm, nằm ngoài phạm vi BTL):

- Đổi hoặc hủy vé tự động khi ngày thi đấu đổi: cần S2 và E2 (outbox) giữa commerce và competition.
- Vai live của scoring phát điểm trực tiếp cho người xem; gateway chưa proxy WebSocket.
- Rate limit và cache ở nginx; chạy nhiều instance (N+1).

## Đóng góp

Commit theo [Conventional Commits](https://www.conventionalcommits.org/).

Tài liệu kỹ thuật bổ sung: [Docs/bai-1.md](Docs/bai-1.md) (workspace và project),
[Docs/bai-2.md](Docs/bai-2.md) (liên kết thư viện và quy ước import).
