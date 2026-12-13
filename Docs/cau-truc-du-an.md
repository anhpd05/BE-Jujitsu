# Cấu trúc dự án BE-Jujitsu (ViJJ Backend)

Tài liệu này giải thích toàn bộ repo `BE-Jujitsu` cho người mới vào nhóm: thư mục nào làm gì, một request đi qua những
đâu, code mới nên đặt ở đâu, chạy và deploy thế nào. Nội dung lấy từ code và tài liệu có trong repo (đối chiếu ngày
23/11/2026; bảng trạng thái mục 3 đối chiếu lại ngày 14/12/2026). Phần nằm ngoài phạm vi BTL ghi rõ "ngoài phạm vi BTL".

Thứ tự đọc gợi ý: mục 1 → 3 (bức tranh chung), mục 5 → 7 (request và cấu trúc code), mục 13 (khi bắt đầu viết tính năng).

## Mục lục

1. [Bức tranh tổng thể](#1-bức-tranh-tổng-thể)
2. [Cây thư mục gốc](#2-cây-thư-mục-gốc)
3. [Năm service](#3-năm-service)
4. [Giao tiếp giữa các service](#4-giao-tiếp-giữa-các-service)
5. [Hành trình của một request](#5-hành-trình-của-một-request)
6. [Xác thực và phân quyền](#6-xác-thực-và-phân-quyền)
7. [Cấu trúc bên trong một app](#7-cấu-trúc-bên-trong-một-app)
8. [Thư viện dùng chung (libs)](#8-thư-viện-dùng-chung-libs)
9. [Quy ước viết code](#9-quy-ước-viết-code)
10. [Dữ liệu](#10-dữ-liệu)
11. [Môi trường dev và lệnh hay dùng](#11-môi-trường-dev-và-lệnh-hay-dùng)
12. [Build, CI/CD và deploy](#12-build-cicd-và-deploy)
13. [Quy trình thêm một tính năng mới](#13-quy-trình-thêm-một-tính-năng-mới)
14. [Nên làm và không nên làm](#14-nên-làm-và-không-nên-làm)
15. [Bản đồ tài liệu](#15-bản-đồ-tài-liệu)
16. [Điểm cần lưu ý](#16-điểm-cần-lưu-ý)

---

## 1. Bức tranh tổng thể

**ViJJ** là nền tảng quản lý và chấm điểm giải đấu Jujitsu, kèm ứng dụng cho người hâm mộ. Nhóm làm có 3 người: Quân,
Tú, anhpd. Hai repo làm song song:

| Repo                     | Nội dung                                                   |
| ------------------------ | ---------------------------------------------------------- |
| `BE-Jujitsu/` (repo này) | Backend microservice: NestJS, Nx monorepo                  |
| `BaseWeb-Jujitsu/`       | Frontend: Next.js 16, React 19, Tailwind 4, TanStack Query |

Hai phân hệ trên cùng một nền tảng:

| Phân hệ                     | Người dùng                                   | Việc chính                                                                      |
| --------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------- |
| Vận hành giải đấu (B2B)     | Ban tổ chức, trọng tài, giám định, nhân viên | Quản lý giải, vận động viên, sơ đồ nhánh, lịch; chấm điểm tại sân; chốt kết quả |
| Ứng dụng người hâm mộ (B2C) | Fan                                          | Xem lịch, sơ đồ, điểm trực tiếp; mua vé, mua hàng (SePay); tin tức, video       |

Ba bài toán kỹ thuật làm nên thiết kế:

1. **Chấm điểm không cần Internet.** Tablet nối máy chủ tại sân qua LAN; máy chủ sân lưu thao tác vào hàng đợi cục bộ,
   có mạng thì đồng bộ lên cloud.
2. **Phát điểm trực tiếp cho hàng nghìn người** qua WebSocket (Socket.IO), tách khỏi luồng ghi điểm.
3. **Mở bán vé đồng loạt không bán vượt chỗ.** Giữ chỗ chính thức trong PostgreSQL, chặn sớm bằng Redis; webhook thanh
   toán xử lý idempotent và có đối soát.

Tech stack:

| Phần            | Công nghệ                                                         |
| --------------- | ----------------------------------------------------------------- |
| Monorepo        | Nx 24, npm workspaces (npm 10), TypeScript 6                      |
| Backend         | Node.js 24, NestJS 11                                             |
| SQL             | PostgreSQL 17 + TypeORM (identity, competition, commerce)         |
| NoSQL           | MongoDB 8 + Mongoose (scoring, nội dung của competition/commerce) |
| Cache, realtime | Redis 7.4, Socket.IO                                              |
| Message         | RabbitMQ 4.4                                                      |
| Xác thực        | JWT RS256 + JWKS, refresh token HMAC xoay vòng                    |
| Thanh toán      | SePay                                                             |
| Test, lint      | Jest, ESLint, Prettier                                            |
| Hạ tầng         | Docker, GitHub Actions, GHCR, Coolify trên VPS                    |

---

## 2. Cây thư mục gốc

```text
BE-Jujitsu/
├── apps/                    5 service NestJS: gateway, identity, competition, commerce, scoring
├── libs/                    9 thư viện dùng chung giữa các service
├── packages/                trống (khai trong workspaces, chưa dùng)
├── rules/                   quy ước phát triển của repo (đọc trước khi làm việc tương ứng)
├── Docs/                    tài liệu: bai-1.md, bai-2.md (Nx), archive/ (thiết kế chi tiết), images/
├── docker/                  script khởi tạo DB (chạy khi volume còn trống)
│   ├── postgres/init/       01-create-dbs.sh  tạo database + user riêng từng service
│   ├── mongo/init/          01-create-users.js
│   └── rabbitmq/            20-memory.conf
├── scripts/
│   ├── gen-jwt-keys.sh      sinh cặp khóa RSA ký JWT cho máy dev
│   └── identity-smoke.sh    kiểm nhanh toàn bộ API identity đang chạy
├── .github/workflows/ci.yml lint, test, build, build image, gọi Coolify deploy
├── Dockerfile               một file cho cả 5 service (--build-arg APP=<service>)
├── docker-compose.apps.yml  5 service chạy trên VPS (Coolify đọc file này)
├── docker-compose.infra.yml hạ tầng DB trên VPS (Postgres, Mongo, 4 Redis, RabbitMQ, pgAdmin, RedisInsight)
├── nx.json                  cấu hình Nx: plugin tự sinh task build/serve/test/lint/typecheck
├── tsconfig.base.json, tsconfig.json
├── eslint.config.mjs, .prettierrc, jest.config.ts, jest.preset.js
├── package.json             workspaces: apps/*, packages/*, libs/*; mọi thư viện npm cài ở đây
├── AGENTS.md                quy tắc chung cho mọi agent/người (CLAUDE.md chỉ nạp lại file này)
├── README.md                tổng quan, kiến trúc, cách bắt đầu
├── .agents/skills/          skill Nx cho agent (nx-generate, nx-run-tasks...)
├── .claude/settings.json    cấu hình Claude Code
└── .env.example             mẫu biến môi trường cấp gốc
```

Ghi chú:

- **Lệnh `npx nx ...` phải chạy trong `BE-Jujitsu/`** (nơi có `nx.json`). Chạy ở thư mục cha sẽ báo
  `The current directory isn't part of an Nx workspace`.
- Mỗi app và lib có `package.json` riêng; tên project Nx đặt ngắn ở `"nx": { "name": ... }` (ví dụ `identity`), còn tên
  package là `@org/identity`.
- File `.env` của từng app (`apps/<app>/.env`) **không commit**. Chỉ commit `.env.example`.

---

## 3. Năm service

Mỗi service là một app Nx, một process NestJS, sở hữu kho dữ liệu riêng.

| Service       | Cổng                                  | Trách nhiệm                                                                                    | Lưu trữ                                                   | Trạng thái                                                                                                                                                                                                                   |
| ------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gateway`     | 3000 trên VPS, 3100 máy dev           | Điểm vào duy nhất: kiểm JWT, CORS, proxy, rate limit, timeout 10 s. Không có nghiệp vụ         | không có                                                  | **Đã làm**                                                                                                                                                                                                                   |
| `identity`    | 3001                                  | Tài khoản, vai trò, phân quyền, cấp JWT RS256, JWKS, phiên đăng nhập, chặn dò mật khẩu         | Postgres `identity_db`, `redis-identity`                  | **Đã làm** (auth, session, phân quyền, vai trò, người dùng, tài khoản nội bộ, nhiệm vụ)                                                                                                                                      |
| `competition` | 3002 (+ TCP 4002)                     | Giải đấu, vận động viên, sơ đồ nhánh, lịch, kết quả chính thức, nội dung                       | Postgres `competition_db`, Mongo `competition_content_db` | **Đã làm**: 19 feature (đăng ký, bốc thăm, trận, lịch theo sàn, cân, kết quả và huy chương, trọng tài, video, thông báo FCM, PRO, tải ảnh, route công khai…) chạy trên VPS; nghe S1 + gói ngày qua TCP 4002, E1 qua RabbitMQ |
| `commerce`    | 3004                                  | Vé, giữ chỗ, đơn hàng, saga thanh toán SePay, hoàn tiền                                        | Postgres `commerce_db`, Redis                             | **Đã làm** cửa hàng: `products/`, `cart/`, `orders/`, `payments/` (cổng SePay, IPN, job hết hạn, hoàn tiền); vé ngoài phạm vi BTL                                                                                            |
| `scoring`     | writer 3005, live 3003, venue tại sân | Một codebase, ba vai trò: ghi điểm, phát điểm trực tiếp (Socket.IO), chấm điểm offline tại sân | Mongo `scoring_db`, Redis                                 | **Đã làm** vai writer (kênh V, S1, E1, phiếu `match_scores`, API tra phiếu) và venue tại sân (`apps/scoring-venue`); vai live ngoài phạm vi BTL                                                                              |

Mô tả ngắn từng service:

- **gateway** (`apps/gateway`): chỉ có hai feature là `core/health/` và `features/proxy/`. Danh sách service phía sau
  nằm ở `features/proxy/services.ts` (`SERVICE_ROUTES`). Gateway không đọc body, không kiểm quyền; quyền do guard của
  từng service kiểm.
- **identity** (`apps/identity`): service hoàn chỉnh nhất, dùng làm **mẫu** cho các service sau (mục 7). Có thêm hai
  lệnh CLI: `nx run identity:migrate` (chạy migration) và `nx run identity:seed` (tạo role và tài khoản SUPER_ADMIN
  đầu tiên từ `SEED_SUPER_ADMIN_*`).
- **competition** (`apps/competition`): khung nền giống identity (kiểm env, TypeORM `competition_db`, Mongo
  `competition_content_db`, `/health`, guard kiểm JWT bằng JWKS), lệnh `nx run competition:migrate` và 13 feature:
  `clubs/`, `athletes/`, `disciplines/`, `events/`, `categories/`; đợt 1 thêm `registrations/` (đăng ký, duyệt, gỡ),
  `brackets/` (bốc thăm KO, vòng tròn), `matches/` (trận, ghi kết quả, đẩy người thắng), `schedules/` (bảng xếp sàn nháp,
  chốt lịch, đánh số trận); thêm `referees/`, `event-referees/` (trọng tài) và `videos/`, `announcements/` (Mongo; thông báo gửi đẩy qua FCM). Route admin dưới
  `/api/competition/admin/...`, route công khai của fan dưới `/public/...`; quyền theo mã trong danh mục chung nên gán
  được cho role. API chi tiết: [api-competition.md](api-competition.md).
  Từ đợt 2 competition còn nghe scoring: S1 và gói ngày qua TCP 4002 (`matches.tcp.controller.ts`,
  `schedules.tcp.controller.ts`), E1 qua RabbitMQ (`matches.consumer.ts`); hợp đồng ở [api-competition.md](api-competition.md) mục 12.
- **commerce** (`apps/commerce`): khung giống competition (kiểm env, TypeORM `commerce_db`, `/health`, guard JWKS, kiểm
  route admin, job `@nestjs/schedule`) và 4 feature cửa hàng `products/`, `cart/`, `orders/`, `payments/` (cổng
  thanh toán SePay), lệnh `nx run commerce:migrate`. API chi tiết: [api-commerce.md](api-commerce.md); luồng mua hàng cho fan: [api-commerce-user.md](api-commerce-user.md).
- **scoring** (`apps/scoring`): vai writer của đợt 3, khung giống competition (kiểm env, Mongo `scoring_db`, `/health`,
  guard JWKS, kiểm route admin) và một feature `features/matches/`. Kênh V (`VenueMatchesController`, xác thực bằng
  header `x-venue-key`) cho laptop sân: lấy gói ngày và mở/hủy mở trận qua S1, lưu phiếu thô từng hiệp vào `match_scores`,
  chốt trận bằng E1 chờ RabbitMQ xác nhận. API tra phiếu cho CMS (`AdminMatchScoresController`, quyền `MATCH_SCORES_VIEW`).
  Venue tại sân là app riêng `apps/scoring-venue` ([api-scoring-venue.md](api-scoring-venue.md)); vai live ngoài phạm vi
  BTL. API chi tiết: [api-scoring.md](api-scoring.md); luật chi
  tiết cho người sửa code: `apps/scoring/src/features/matches/context.md`.

Feature của từng service và hướng mở rộng ngoài phạm vi BTL (xem `rules/cau-truc-app.md` mục 8):

| Service       | Feature                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `competition` | Đã có `clubs/`, `athletes/`, `athlete-profiles/`, `disciplines/`, `events/`, `categories/`, `registrations/`, `brackets/`, `matches/` (`matches.consumer.ts` nhận E1, `matches.tcp.controller.ts` nhận S1), `schedules/` (`schedules.tcp.controller.ts` trả gói ngày), `weigh-in/`, `results/`, `referees/`, `event-referees/`, `referee-assignments/`, `videos/`, `announcements/` (Mongo, gửi đẩy FCM), `pro/`, `uploads/`. Mở rộng: phát E2 qua outbox khi chốt lịch |
| `commerce`    | Đã có `products/`, `cart/`, `orders/`, `payments/` (cửa hàng). Mở rộng: `tickets/` (vé, giữ chỗ), `orders/` nhận E2, hoàn tiền tự động qua API SePay                                                                                                                                                                                                                                                                                                                    |
| `scoring`     | Đã có `matches/` (kênh V, S1, E1, tra phiếu); venue tại sân ở `apps/scoring-venue` (`day-package/`, `desk/`, `matches/`). Mở rộng: `live/` (Socket.IO)                                                                                                                                                                                                                                                                                                                  |

---

## 4. Giao tiếp giữa các service

Danh sách đóng, không thêm kiểu mới khi chưa bàn với nhóm:

| Mã  | Kiểu                            | Hướng                                  | Mục đích                                           |
| --- | ------------------------------- | -------------------------------------- | -------------------------------------------------- |
| S1  | TCP đồng bộ (3 s)               | scoring writer → competition           | Mở trận, hủy lần mở trận, lấy gói dữ liệu một ngày |
| S2  | TCP đồng bộ (3 s)               | commerce → competition                 | Truy vấn trạng thái ngày thi đấu                   |
| E1  | RabbitMQ                        | scoring → competition                  | Trận đã chốt kết quả                               |
| E2  | RabbitMQ + transactional outbox | competition → commerce                 | Ngày thi đấu bị hủy hoặc đổi lịch                  |
| V   | HTTPS                           | máy chủ sân → gateway → scoring writer | Đồng bộ thao tác chấm điểm                         |
| W1  | Webhook                         | SePay → gateway → commerce             | Thông báo thanh toán (IPN)                         |

Ba nguyên tắc:

1. **Không truy vấn chéo cơ sở dữ liệu** giữa các service. Muốn dữ liệu của service khác thì gọi qua TCP hoặc nhận qua
   RabbitMQ.
2. **Mọi lời gọi ra ngoài service đều có timeout**; chỉ retry ở một tầng.
3. **Luồng nhiều bước** (mua vé, mở trận, hủy ngày thi đấu) dùng saga hoặc bước bù trừ.

Mọi thứ hai service nói với nhau qua TCP/RabbitMQ (tên lệnh, tên queue, khuôn dữ liệu) nằm ở **một file cho mỗi cặp
service**: `libs/messaging/src/lib/<bên-gọi>-<bên-nhận>.contract.ts` (ví dụ `scoring-competition.contract.ts`). Cách
gửi nhận dùng chung (quorum queue + DLQ, ack/nack, đổi lỗi TCP thành `{ code, status }`, kiểm payload) ở
`libs/messaging/src/lib/rabbitmq-tcp.transport.ts`. `libs/constants` chỉ giữ hằng số nhiều service dùng không phải tên
message; `libs/contracts` giữ `error-body`, `permissions`. Cách xử lý RabbitMQ (quorum queue, DLQ; lỗi hạ tầng
`reject(msg, true)`, lỗi nghiệp vụ `nack(msg, false, false)`, cấm `nack` có requeue) ở `rules/ha-tang-docker.md`.

Từ đợt 2, competition nghe:

- **S1** qua TCP 4002: `match.start`, `match.abort`, `day-package.get`. Cổng 4002 không có xác thực nên chỉ mở trong
  mạng nội bộ (máy dev nghe `127.0.0.1`, Docker không publish cổng ra host).
- **E1** qua queue `competition.match-finished` (tin lỗi vào `competition.match-finished.dlq`). Luật: kết quả từ sân luôn
  được ghi (đè cả kết quả BTC nhập tay), tin trùng đúng kết quả đang lưu thì bỏ qua, chỉ nhận trận đã nằm trong lịch công
  bố. Chỉ được có **một** competition nghe queue chung.

Chi tiết lệnh, khuôn dữ liệu, mã lỗi: [api-competition.md](api-competition.md) mục 12.

---

## 5. Hành trình của một request

Ví dụ: app fan gọi `POST https://api.aixstar.bond/api/identity/auth/login`.

```text
Client (FE / app)
   │  HTTPS
   ▼
Traefik (coolify-proxy, VPS)          ← chỉ cổng 80/443 mở ra Internet
   │
   ▼
gateway :3000   (apps/gateway/src/main.ts, các bước chạy đúng thứ tự)
   1. createRequestLogger   sinh x-request-id mới (bỏ mã client gửi), ghi dòng "→ POST /api/..."
   2. enableCors            chỉ origin trong CORS_ORIGINS; preflight OPTIONS trả 204 tại gateway
   3. createAccessTokenCheck  có Authorization thì kiểm chữ ký bằng JWKS của identity
                              sai/hết hạn → 401; không tải được JWKS → 503; không có header → cho qua
   4. removeClientIdentityHeaders  xóa header x-user-* do client tự ghi
   5. createServiceProxy    /api/identity/** → http://identity:3001/api/** (xfwd thêm X-Forwarded-*, timeout 10 s)
   │
   ▼
identity :3001   (apps/identity)
   6. AccessTokenGuard (APP_GUARD)   đọc metadata @Public/@UserRoute/@AdminRoute của route
   7. ValidationPipe                 whitelist + forbidNonWhitelisted: trường lạ trong body → 400
   8. AuthController → AuthService → UsersRepository / SessionService → Postgres, Redis
   │
   ▼
Response đi ngược lại; gateway ghi dòng "← 200 POST /api/... identity 123ms"
```

Điểm cần nhớ:

- Gateway **không** kiểm quyền và **không** đọc body (`bodyParser: false`), nên POST đi thẳng xuống service.
- Mọi route ở service mặc định bị chặn **403 `ROUTE_ACCESS_NOT_DECLARED`** nếu quên khai `@Public/@UserRoute/@AdminRoute`.
- Lỗi do gateway tự trả có dạng `IErrorBody` (`libs/contracts/src/lib/error-body.ts`):
  `{ statusCode, code, message, requestId, service: 'gateway' }`.

| Mã  | `code`                | Khi nào                                       |
| --- | --------------------- | --------------------------------------------- |
| 401 | `UNAUTHORIZED`        | Token sai chữ ký, hết hạn, thiếu claim        |
| 404 | `NOT_FOUND`           | Path không thuộc service nào                  |
| 503 | `SERVICE_UNAVAILABLE` | Service tắt, hoặc gateway không tải được JWKS |
| 504 | `GATEWAY_TIMEOUT`     | Service chưa trả header nào sau 10 giây       |

- Lỗi của service chuyển nguyên về client. FE báo lỗi kèm `requestId` thì tìm đúng cặp dòng `→` và `←` có mã đó trong
  log Coolify. Lỗi 5xx ghi mức `error`, 4xx mức `warn`. Không log `/api/health`, `OPTIONS`, body, query.
- `TRUST_PROXY_HOPS` (số proxy đứng trước app) quyết định IP người dùng đọc được; identity dùng IP này để khóa đăng nhập
  theo (email + IP). Giá trị: gateway VPS `1`, identity VPS `2`, máy dev gateway `0` và identity `1`.
- Identity còn prefix `api` thay vì `api/identity`, nên gateway bỏ chữ `/identity` khỏi path khi chuyển tiếp (cờ
  `stripName` trong `services.ts`). Khi identity đổi prefix thì xóa cờ này.

---

## 6. Xác thực và phân quyền

### 6.1 Hai loại tài khoản

| Loại         | Bảng                    | Id       | Dùng ở           | Refresh token                                                     |
| ------------ | ----------------------- | -------- | ---------------- | ----------------------------------------------------------------- |
| `user` (fan) | `users`                 | `us_...` | App người hâm mộ | Trả trong **body** JSON, app tự cất                               |
| `admin`      | `admins` (có `role_id`) | `ad_...` | CMS              | Cookie **HttpOnly** `vijj_admin_rt`, `sameSite: strict`, `secure` |

### 6.2 API của identity (qua gateway thêm `/api/identity`)

| Method     | Path                                             | Quyền                                    |
| ---------- | ------------------------------------------------ | ---------------------------------------- |
| POST       | `/auth/register`, `/auth/login`, `/auth/refresh` | Public                                   |
| POST       | `/auth/logout`                                   | Fan đã đăng nhập                         |
| GET, PATCH | `/me`                                            | Fan                                      |
| POST       | `/admin/auth/login`, `/admin/auth/refresh`       | Public (refresh đọc cookie)              |
| POST       | `/admin/auth/logout`                             | Mọi admin                                |
| GET        | `/admin/me`                                      | Mọi admin                                |
| GET        | `/.well-known/jwks.json`                         | Public (service khác tải khóa công khai) |
| GET        | `/health`                                        | Public (ping DB)                         |

### 6.3 Vòng đời token và phiên

- **Access token**: JWT RS256, sống **15 phút** (`ACCESS_TOKEN_TTL_SECONDS`). Payload chỉ có `sub`, `type`, `sid`, và với
  admin có thêm `roles`, `perms`. Không chứa tên, email, số điện thoại.
- **Refresh token**: sống **7 ngày** tính từ lúc đăng nhập (xoay token **không** kéo dài). Không lưu token trong Redis;
  token đúng khi chữ ký HMAC đúng và "đời", "nonce" khớp phiên trong Redis (`features/session/refresh-token.ts`).
- **Phiên** (`identity:session:<sid>`): tối đa **5 phiên** mỗi tài khoản; đăng nhập máy thứ 6 thì phiên cũ nhất bị đẩy ra.
- **Ân hạn 15 giây** (`REFRESH_GRACE_MS`): hai tab cùng làm mới một lúc không bị đăng xuất; token cũ dùng lại trong
  khoảng này nhận lại token đời hiện tại (`GRACE`). Ngoài ân hạn là dùng lại token cũ (`REUSE`) → xóa phiên.
- Các thao tác phiên chạy bằng **Lua** (`session.scripts.ts`) để hai request song song không chen nhau.
- **Chặn dò mật khẩu**: sai 5 lần trong 15 phút theo (loại tài khoản + email + IP) thì khóa 10 phút, trả `429` kèm
  `Retry-After`. Sai email, sai mật khẩu, tài khoản `LOCKED` đều trả chung `INVALID_CREDENTIALS`, và luôn tốn đúng một
  lần `bcrypt.compare` (dùng hash giả khi email không tồn tại) để không lộ email có hay không.
- `refresh` luôn đọc Postgres (không dùng cache hồ sơ), nên tài khoản vừa bị khóa không lấy được token mới.
- Lỗi DB/Redis khi đăng nhập trả `503 AUTH_UNAVAILABLE`, không trả 401 hay 500.

### 6.4 Ba decorator khai quyền cho route

Định nghĩa ở `libs/guards/src/lib/auth.guard.ts`:

| Decorator                    | Nghĩa                                            |
| ---------------------------- | ------------------------------------------------ |
| `@Public()`                  | Không cần đăng nhập                              |
| `@UserRoute()`               | Fan đã đăng nhập (token hợp lệ, `type = 'user'`) |
| `@AdminRoute('ANY_ADMIN')`   | Mọi admin                                        |
| `@AdminRoute('SUPER_ADMIN')` | Chỉ SUPER_ADMIN (quản lý role, tài khoản admin)  |
| `@AdminRoute('USERS_LIST')`  | Admin có quyền mã `USERS_LIST` (xem 6.5)         |

Guard `AccessTokenGuard` kiểm theo 4 bước: (1) route khai dành cho ai, quên khai thì 403; (2) kiểm access token, gắn
`request.user`; (3) đúng loại tài khoản (fan không vào route admin và ngược lại); (4) với route admin: `SUPER_ADMIN`
qua hết, còn lại so `method + path` của route với `perms` trong token, không có thì `403 PERMISSION_DENIED`.

Lấy người dùng hiện tại trong controller: `@CurrentUser() user: IAuthUser`.

### 6.5 Quyền trong DB

- Một quyền = `method` + mẫu route **không có tiền tố `/api`**, ví dụ `{ method: 'GET', path: '/admin/users/:id' }`
  (`toPermissionPath` bỏ `/api`).
- **Danh mục quyền chung** nằm ở `libs/contracts/src/lib/permissions.ts` (`ALL_PERMISSIONS`, mọi service): mỗi quyền có
  mã (`CLUBS_CREATE`), `appService`, `module` (tên thư mục feature), method, path, tên hiển thị và `requires` (quyền phải
  chọn kèm). Thêm route admin mới thì thêm một mục ở đó rồi gắn `@AdminRoute('<MÃ>')`.
- Mỗi service dùng `AdminRouteScanner` (`libs/guards`) lúc khởi động để kiểm method + path của route khớp danh mục, lệch
  thì app dừng (identity: `PermissionSyncService`; competition: `core/admin-routes/`). Riêng **identity** còn ghi cả danh
  mục vào bảng `permissions`, nên màn phân quyền của CMS thấy đủ quyền của mọi service. Quyền bị bỏ khỏi danh mục thì
  **không** bị xóa (tránh mất quyền đã gán), cần thì dọn tay. Quyền của service mới chỉ hiện ở CMS sau khi identity được
  khởi động lại (hoặc deploy) với danh mục mới.
- Role: `SUPER_ADMIN`, `ADMIN`, `STAFF` (hệ thống) và role tùy biến do SUPER_ADMIN tạo. Bảng `roles`, `role_permissions`.

### 6.6 Service khác kiểm token thế nào

`AccessTokenVerifier` là một `abstract class` trong `libs/guards`. Mỗi app tự cài và đăng ký:

```ts
// identity: kiểm bằng khóa của chính nó
{ provide: AccessTokenVerifier, useExisting: TokenService }
{ provide: APP_GUARD, useClass: AccessTokenGuard }
```

Service khác (competition, commerce...) sẽ viết một class `implements AccessTokenVerifier` dùng `JwksVerifier`
(`libs/guards/src/lib/jwks.verifier.ts`): tải khóa công khai từ `/api/.well-known/jwks.json` của identity, nhớ lại, tải
lại tối đa 30 giây một lần khi gặp `kid` lạ. Gateway cũng dùng đúng class này.

---

## 7. Cấu trúc bên trong một app

Mọi app trong `apps/` theo cùng một cây (mẫu: `apps/identity`). Chi tiết ở `rules/cau-truc-app.md`.

```text
apps/<app>/
├── package.json, webpack.config.js, tsconfig*.json, jest.config.cts, eslint.config.mjs, .env.example
└── src/
    ├── main.ts                    khởi động: prefix, ValidationPipe, Swagger, trust proxy, listen
    ├── app/app.module.ts          module gốc: ConfigModule, DB, Redis, import các feature, guard toàn app
    ├── assets/                    file tĩnh chép vào bản build
    ├── config/env.validation.ts   kiểm biến môi trường lúc khởi động (thiếu → app không chạy, log tên biến)
    ├── common/                    chỉ app này dùng, nhiều feature cùng dùng
    │   ├── constants.ts           thời hạn, giới hạn, tên khóa Redis, tên cookie
    │   ├── utils.ts               hàm thuần nhỏ (sinh id, chuẩn hóa email)
    │   └── validators.ts          decorator class-validator tự viết
    ├── core/                      hạ tầng của app, KHÔNG có nghiệp vụ
    │   ├── database/              data-source.ts (entity, migration), migration, cli.ts (migrate, seed)
    │   ├── health/                health.controller.ts
    │   └── clients/               client TCP gọi service khác (khi ≥ 2 feature dùng)
    └── features/<feature>/        một vùng nghiệp vụ
```

Không có thư mục nào khác ở cấp `src/`. Thư mục chưa có file thì chưa tạo.

### 7.1 Một feature gồm gì

```text
features/<feature>/
├── <feature>.module.ts              đúng MỘT module (không lồng module con)
├── <resource>.controller.ts         HTTP (route fan trước, route admin sau, cùng file)
├── <resource>.tcp.controller.ts     @MessagePattern cho lời gọi TCP từ service khác
├── <resource>.consumer.ts           nhận message RabbitMQ
├── <resource>.gateway.ts            Socket.IO
├── <resource>.cron.ts               việc chạy theo lịch
├── <resource>.service.ts            nghiệp vụ, dùng thẳng Repository<Entity> của TypeORM (không có lớp repository riêng)
├── <flow>.saga.ts                   luồng nhiều bước có bước bù trừ
├── <target>.client.ts               client TCP tới service khác (chỉ feature này dùng)
├── <name>.script.ts                 Lua script Redis, cạnh service dùng nó
├── dto/<action>-<resource>.dto.ts   mỗi class một file
├── entities/<resource>.entity.ts    PostgreSQL (TypeORM), mỗi entity một file
├── schemas/<resource>.schema.ts     MongoDB (Mongoose)
├── types/<feature>.types.ts         kiểu dùng ở ≥ 2 file
├── *.spec.ts                        cạnh file nó kiểm
└── context.md                       BẮT BUỘC, tối đa 30 dòng
```

Chỉ tạo file cần dùng.

### 7.2 Ví dụ: các feature của identity

| Feature        | Việc                                                                   | Gồm                                                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth/`        | register, login, refresh, logout, `/me`, `/admin/me`, chặn dò mật khẩu | `auth.controller.ts` (hai class: `AuthController` cho fan, `AdminAuthController` cho admin), `auth.service.ts`, `me.controller.ts`, `me.service.ts`, `login-attempts.service.ts` + `.script.ts` (Lua), `profile-cache.ts`, `dto/`, `types/` |
| `session/`     | Phiên Redis, ký access token, xoay refresh token, JWKS                 | `session.service.ts`, `token.service.ts` (cũng là `AccessTokenVerifier`), `refresh-token.ts`, `session.scripts.ts` (Lua), `jwks.controller.ts`                                                                                              |
| `users/`       | Bảng `users`; API admin quản lý fan (`/admin/users`)                   | `users.controller.ts`, `users.service.ts` (cũng dùng cho đăng ký), `entities/user.entity.ts`, `dto/`                                                                                                                                        |
| `admins/`      | Bảng `admins`; API quản lý tài khoản admin                             | `admins.controller.ts`, `admins.service.ts`, `entities/admin.entity.ts`, `dto/`                                                                                                                                                             |
| `roles/`       | Bảng `roles`, `role_permissions`; tạo, đổi tên, xóa role, gán quyền    | `roles.controller.ts`, `roles.service.ts`, `entities/role.entity.ts`, `dto/`                                                                                                                                                                |
| `permissions/` | Bảng `permissions`; ghi danh mục quyền vào DB lúc khởi động            | `permission-sync.service.ts`, `permissions.controller.ts`, `permissions.service.ts`, `entities/permission.entity.ts`                                                                                                                        |

Ví dụ khác: `apps/competition/src/features/` có `clubs/`, `athletes/`, `disciplines/`, `events/`, `categories/`; mỗi
feature một module, một hoặc hai controller (route công khai của fan trước, route admin sau, cùng file), service dùng
thẳng `Repository<Entity>`, và `context.md`.

Vì sao chia như vậy: `login-attempts.service.ts` chỉ `auth` dùng nên nằm trong `auth/`. Còn `session` được cả `auth` lẫn
guard toàn app dùng, nên là feature riêng gom mọi thứ cùng vòng đời phiên.

### 7.3 Luật chia feature

1. Feature = một **vùng nghiệp vụ** (đăng nhập, giải đấu, vé, đơn hàng), không phải một class hay một bảng.
2. Tài nguyên liên quan để **phẳng trong một thư mục, một module**.
3. Linh kiện chỉ một feature dùng thì nằm trong feature đó; dùng ở ≥ 2 nơi thì thành feature riêng.
4. **Mỗi entity một file, nằm ở feature sở hữu bảng.** Feature khác cần bảng đó thì import module của feature chủ.
5. Gọi feature khác trong cùng app: import module mà feature kia `exports`, inject class của nó. Không vòng (A → B → A).
6. Không tách feature chỉ để có thư mục: feature mới phải có bảng/khóa riêng hoặc API riêng.

### 7.4 Đặt tên file và class

| Loại              | File                            | Class                                         |
| ----------------- | ------------------------------- | --------------------------------------------- |
| Module            | `tickets.module.ts`             | `TicketsModule`                               |
| Controller HTTP   | `tickets.controller.ts`         | `TicketsController`, `AdminTicketsController` |
| Controller TCP    | `match-days.tcp.controller.ts`  | `MatchDaysTcpController`                      |
| Consumer RabbitMQ | `match-results.consumer.ts`     | `MatchResultsConsumer`                        |
| Service           | `tickets.service.ts`            | `TicketsService` (phải có nghiệp vụ)          |
| Entity            | `entities/ticket.entity.ts`     | `Ticket`                                      |
| Schema Mongo      | `schemas/match-score.schema.ts` | `MatchScore`                                  |
| DTO               | `dto/create-ticket.dto.ts`      | `CreateTicketDto`                             |
| Kiểu              | `types/tickets.types.ts`        | `ITicketHold`                                 |

Thư mục, file: kebab-case.

### 7.5 Tra nhanh: code đặt ở đâu

| Code                                                | Chỗ                                                             |
| --------------------------------------------------- | --------------------------------------------------------------- |
| Hằng số chỉ app này dùng                            | `src/common/constants.ts`                                       |
| Tên lệnh, tên queue, khuôn dữ liệu giữa hai service | `libs/messaging/src/lib/<bên-gọi>-<bên-nhận>.contract.ts`       |
| Hằng số nhiều service dùng (không phải tên message) | `libs/constants`                                                |
| Guard, decorator quyền                              | `libs/guards`                                                   |
| Decorator validation tự viết                        | `src/common/validators.ts`                                      |
| Biến môi trường                                     | `src/config/env.validation.ts`                                  |
| Migration, seed                                     | `src/core/database/`                                            |
| Health check                                        | `src/core/health/`                                              |
| Client TCP tới service khác                         | 1 feature dùng: trong feature; ≥ 2 feature: `src/core/clients/` |
| Bảng outbox, worker gửi outbox                      | Feature phát sự kiện                                            |
| Lua script Redis                                    | Cạnh service dùng nó, `<name>.script.ts`                        |
| Spec                                                | Cạnh file nó kiểm                                               |

### 7.6 `context.md` của mỗi feature

Bắt buộc, tối đa 30 dòng, viết từ code thật. Đổi route, bảng, khóa Redis, message thì sửa `context.md` **trong cùng
commit**. Mẫu gồm các mục: mô tả 1–3 câu, Dữ liệu sở hữu, API, Message (nếu có), Phụ thuộc, Luật nghiệp vụ chính. Xem
ví dụ thật ở `apps/identity/src/features/session/context.md`.

### 7.7 Hai lớp: controller → service (không có lớp repository riêng)

```text
Controller   nhận HTTP, DTO, decorator quyền, đổi tên trường cho response    (không có nghiệp vụ)
   │
Service      nghiệp vụ: kiểm trùng, kiểm trạng thái, ghép dữ liệu; gọi DB    (qua Repository<Entity> của TypeORM)
```

`Repository<T>` của TypeORM đã là repository pattern nên không bọc thêm lớp nào (không `*.repository.ts`, không
`BaseRepository`). Service inject `@InjectRepository(Entity)`; module đăng ký `TypeOrmModule.forFeature([Entity])` và
`exports: [TypeOrmModule]` để feature khác dùng. Ví dụ thật: `ClubsController.createClub` → `ClubsService.createClub` →
`Repository<Club>.save`.

---

## 8. Thư viện dùng chung (libs)

| Lib             | Import                                                                                                | Nội dung hiện có                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guards`        | `@org/guards/auth.guard`, `auth.model`, `jwks.verifier`, `access-token-claims`, `admin-route-scanner` | **Đã có code thật.** Guard, decorator quyền, kiểu JWT, kiểm JWT bằng JWKS, quét route admin                                                                                                             |
| `configuration` | `@org/configuration/redis.module`, `typeorm.options`, `swagger`, `env-validation`                     | **Đã có code thật.** Module Redis (`REDIS_CLIENT`), dựng cấu hình TypeORM, `setupSwagger`, hàm dựng kiểm env                                                                                            |
| `middlewares`   | `@org/middlewares/request-logger`                                                                     | **Đã có code thật.** `createRequestLogger`, `REQUEST_ID_HEADER`                                                                                                                                         |
| `contracts`     | `@org/contracts/error-body`                                                                           | Mới có `IErrorBody`                                                                                                                                                                                     |
| `constants`     | `@org/constants/constants`                                                                            | Mới là khung (hàm mẫu của generator)                                                                                                                                                                    |
| `utils`         | `@org/utils/utils`                                                                                    | Mới là khung                                                                                                                                                                                            |
| `decorators`    |                                                                                                       | Mới là khung (`DecoratorsModule` rỗng)                                                                                                                                                                  |
| `interceptors`  |                                                                                                       | Mới là khung                                                                                                                                                                                            |
| `messaging`     | `@org/messaging/scoring-competition.contract`, `@org/messaging/rabbitmq-tcp.transport`                | **Đã có code thật.** Hợp đồng scoring ↔ competition (tên lệnh, queue, khuôn dữ liệu); đường truyền: `QuorumRmqServer` (tự khai DLQ), `RmqSettleFilter`, `RpcErrorCodeFilter`, `createRpcValidationPipe` |

### 8.1 Quy tắc import: theo từng file, không import cả gói

```ts
import { REDIS_CLIENT } from '@org/configuration/redis.module'; // đúng
import { REDIS_CLIENT } from '@org/configuration'; // SAI: bị chặn (ERR_PACKAGE_PATH_NOT_EXPORTED)
```

Đường dẫn = `@org/<lib>/` + đường dẫn file trong `libs/<lib>/src/lib/` bỏ đuôi `.ts`. Ví dụ
`libs/guards/src/lib/auth.guard.ts` → `@org/guards/auth.guard`. **Lib không có `src/index.ts`** (không dùng barrel):
import một thứ chỉ nạp đúng file đó, và nhìn import là biết code ở đâu.

Cơ chế nằm ở `exports` trong `package.json` của lib:

```jsonc
"exports": {
  "./package.json": "./package.json",
  "./*": {
    "@org/source": "./src/lib/*.ts",   // editor/TypeScript đọc mã nguồn
    "types": "./dist/lib/*.d.ts",
    "import": "./dist/lib/*.js",
    "default": "./dist/lib/*.js"        // Node lúc chạy đọc bản đã build
  }
}
```

### 8.2 Cách một app dùng được lib

1. App khai trong `apps/<app>/package.json`: `"dependencies": { "@org/guards": "*" }` (npm ghi `"*"`, không ghi `workspace:*`).
2. `npm install` (npm tạo liên kết `node_modules/@org/guards` → `libs/guards`; lib **không** tải từ npm, không publish).
3. `npx nx sync` (cập nhật `references` trong tsconfig của app).
4. Kiểm tra: `npx nx graph --print` phải có cạnh `<app> → <lib>`.

Không thêm `paths` vào `tsconfig.base.json`. Thư viện npm ngoài cài ở `package.json` gốc rồi khai lại ở app/lib dùng nó,
**một phiên bản cho cả repo**.

### 8.3 Luật quan trọng nhất

**Service không import code của service khác** (`apps/scoring` không được `import` từ `apps/competition/...`). Cần dùng
chung thì đưa vào `libs/`; cần gọi nhau lúc chạy thì qua TCP hoặc RabbitMQ.

Không tạo lib chứa entity TypeORM hay schema Mongoose dùng chung (trái nguyên tắc "mỗi service một kho riêng").

### 8.4 Tạo lib mới

Chọn generator theo việc lib có dùng decorator của Nest hay không: `constants`, `contracts`, `utils` dùng
`@nx/js:library`; còn lại (`guards`, `configuration`, ...) dùng `@nx/nest:library`. Sau khi generate phải xóa
`src/index.ts`, sửa `exports` như trên, khai `@nestjs/common` (nếu là lib Nest). Chi tiết: `rules/tao-lib.md`.

---

## 9. Quy ước viết code

Nguồn: `AGENTS.md`, `rules/kien-truc-code.md`.

### 9.1 Kiến trúc

| Luật                                 | Nghĩa                                                                                                                                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hợp đồng là `abstract class`         | Không dùng `interface` + chuỗi/Symbol + `@Inject('...')`. `interface` biến mất lúc chạy nên Nest không inject được; `abstract class` vừa là kiểu vừa là tên để inject. Ví dụ: `AccessTokenVerifier`         |
| Không bọc `Repository<T>`            | Không viết `*.repository.ts`, `BaseRepository`: service inject thẳng `@InjectRepository(Entity)` và gọi `findOneBy`, `find`, `save`, `update`, `softDelete`...                                              |
| Mọi entity Postgres có xóa mềm       | Entity `extends TimestampedEntity` (`@org/configuration/timestamped.entity`): `created_at`, `updated_at`, `deleted_at`. Xóa bằng `softDelete()`; `update()` và SQL thô **không** tự lọc dòng đã xóa         |
| Không `any`, không ép kiểu để im lỗi | Hàm có thể không thấy thì trả `T \| null` thật, không `as T`                                                                                                                                                |
| Không hardcode                       | Thời hạn, giới hạn, khóa Redis, tên cookie ở `src/common/constants.ts`; bí mật ở biến môi trường                                                                                                            |
| Mỗi thư mục một việc                 | `session/`, `login-attempts/`; không gom 2 việc vào một chỗ                                                                                                                                                 |
| Redis: lệnh tường minh               | `hSet`, `hGetAll`, `zAdd`, `expire`; ghi nhiều khóa thì `multi()...exec()`. Lua chỉ khi phải đọc rồi ghi trong một bước (khóa, đếm có ngưỡng), đặt ở `*.script.ts` và ghi rõ `KEYS`, `ARGV`, giá trị trả về |

Cột chỉ nhận vài giá trị cố định của bảng **mới** dùng `@Column({ type: 'enum', enum: [...] })`, không dùng `@Check`;
bảng đã có dữ liệu thì giữ `varchar` (đổi kiểu cột làm TypeORM xóa rồi tạo lại cột), chặn giá trị ở code bằng kiểu union.
Chi tiết và mẫu: `rules/kien-truc-code.md`.

Ngoại lệ đã biết: identity còn dùng Lua cho phiên và khóa đăng nhập sai. Đang chạy đúng nên giữ nguyên.

### 9.2 Đặt tên (cấm đặt tên vớ vẩn)

| Loại                              | Đúng                                                                  | Sai                                                                 |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Hàm                               | `findByEmailWithPassword`, `rotateRefreshToken`, `getFromCacheOrLoad` | `peekOwner`, `signFor`, `cached`, `run`, `handle`, `process`, `doX` |
| Biến, tham số                     | `refreshToken`, `sessionOwner`, `lockRemainingMs`                     | `t`, `res2`, `tmp`, `data`, `peek`, `ok`                            |
| Hằng                              | `REFRESH_TTL_MS`, `LOGIN_LOCK_SECONDS` (VIẾT_HOA, số thì có đơn vị)   | `TTL`, `LIMIT`                                                      |
| Interface                         | `IAuthUser`, `ISessionOwner` (tiền tố `I`)                            | `AuthUser` cho interface                                            |
| `type`, `class`, `abstract class` | `AccessTokenVerifier`, `RouteAccess` (không thêm `I`)                 |                                                                     |
| Khóa Redis, metadata              | `identity:session:<sid>`, `'routeAccess'`                             | ký hiệu khó đoán                                                    |
| Helper trong test                 | `createGuard`, `buildTestToken`, `createAuthServiceWithMocks`         | `setup`, `forge`                                                    |

Tên do framework quy định (`onModuleInit`, `canActivate`) giữ nguyên.

### 9.3 Comment

Người đọc là sinh viên mới làm quen microservice. Comment đầu hàm (đầu class, hằng) chỉ 1–2 dòng cô đọng nói **nó làm
gì** (nhận gì, trả gì, khi nào báo lỗi), không chép lại tên hàm. Phần giải thích chính nằm **trong thân hàm**, ngay trên
hoặc cuối dòng code nó nói tới: dòng này để làm gì, ý nghĩa ra sao, kèm ví dụ khi cần; hàm nhiều bước ghi
`// Bước 1: …`, `// Bước 2: …`; tham số cấu hình có comment cuối từng dòng. Mỗi comment tối đa 2–3 dòng. Không vẽ sơ đồ
đánh số ①②③, không có đoạn "Tóm lại 3 điều". Comment viết bằng tiếng Việt. Mẫu: `libs/messaging/src/lib/rabbitmq-tcp.transport.ts`.

### 9.4 Test

`AGENTS.md` nói hạn chế tạo `.spec.ts`: chỉ viết khi được yêu cầu hoặc logic dễ sai. `rules/truoc-commit.md` lại ghi code
mới (provider, guard, service nghiệp vụ) cần có spec kiểm hành vi. Hai chỗ này hơi lệch nhau; thực tế code hiện có test ở
những chỗ logic nhạy cảm (guard, session, login-attempts, proxy). Chưa chắc thì hỏi nhóm.

---

## 10. Dữ liệu

Mỗi service chỉ dùng kho của chính nó. Trên VPS có **một stack hạ tầng dùng chung** (`/opt/vijj`, file
`docker-compose.infra.yml`):

| Thành phần          | Chi tiết                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL 17       | Database và user riêng từng service: `identity_db`/`identity_user`, `competition_db`, `commerce_db`. Cổng 5432 (pgAdmin ở 5050)                                                      |
| MongoDB 8           | Replica set một node `rs0` (có transaction, change stream). Cổng publish 27019. DB: `scoring_db`, `competition_content_db`, nội dung của commerce                                    |
| Redis (4 container) | `redis-scoring` (16379, AOF), `redis-commerce` (16380, không lưu đĩa), `redis-competition` (16381, dự phòng), `redis-identity` (16382, **có mật khẩu**, AOF, 512 MB, `volatile-ttl`) |
| RabbitMQ 4.4        | Cổng 5672, trang quản trị 15672. Queue do app tự khai (`assertQueue`), quorum queue, tin persistent                                                                                  |

### 10.1 PostgreSQL của identity

5 bảng, khởi tạo bằng migration `core/database/1763700000000-init-identity.ts`, sau đó đổi bằng các migration sinh từ
entity (xem 10.3). Đủ cột `created_at`, `updated_at`, `deleted_at` (xóa mềm):

| Bảng               | Ghi chú                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `roles`            | `id` serial, `code` (unique), `name`, `is_system` (3 role hệ thống không đổi tên, không xóa)                                             |
| `permissions`      | `code` (unique), `app_service`, `module`, `method`, `path`, `name`; unique (`method`, `path`); ghi từ danh mục quyền chung               |
| `role_permissions` | Bảng nối, `ON DELETE CASCADE`                                                                                                            |
| `users`            | `id` `us_...`, `email` (unique trên `lower(email)`), `password_hash` (cột `select: false`), `full_name`, `phone`, `status` ACTIVE/LOCKED |
| `admins`           | Như `users` nhưng id `ad_...`, có `role_id` → `roles`                                                                                    |

### 10.1b PostgreSQL của competition

Bảng trong `competition_db`, id số tự tăng, mọi bảng xóa mềm: `clubs`, `athletes` (`club_id` → `clubs`), `disciplines`,
`events`, `categories` (`event_id` → `events`, `discipline_id` → `disciplines`). Đợt 1 thêm `registrations` (hồ sơ đăng
ký của VĐV vào hạng mục; hồ sơ đội trỏ trưởng đội qua `parent_id`), `slots` (sàn của một ngày thi đấu: giờ bắt đầu,
phút mỗi trận, phút nghỉ) và `matches` (trận của sơ đồ: vòng, hai hồ sơ đỏ/xanh, `next_match_id` + `next_corner` cho
nhánh KO, kết quả, `bout_number`, `slot_id` + `queue_position` của lịch đã chốt, `draft_slot_id` của bảng nháp). Unique
chỉ tính giữa dòng chưa xóa: tên giải, mã loại hình, tên hạng mục trong một giải, tên viết tắt CLB. Chi tiết từng bảng ở
`context.md` của feature và API ở [api-competition.md](api-competition.md).

Email luôn so bằng `lower(email)` để dùng đúng index. Trùng email do unique index chặn, trả `409 EMAIL_EXISTS` (không
kiểm trước rồi mới insert vì hai request song song cùng lọt).

### 10.2 Khóa Redis của identity

Mọi khóa đều có TTL vì `redis-identity` dùng `volatile-ttl`. Hàm ghép tên khóa: `REDIS_KEYS` ở
`apps/identity/src/common/constants.ts`.

| Khóa                                      | Kiểu       | Dùng cho                                                  |
| ----------------------------------------- | ---------- | --------------------------------------------------------- |
| `identity:session:<sid>`                  | Hash       | Chủ phiên, đời và nonce của refresh token                 |
| `identity:account-sessions:<type>:<id>`   |            | Danh sách phiên của tài khoản (để đẩy phiên cũ khi quá 5) |
| `identity:login-fail:<type>:<email>:<ip>` | String đếm | Số lần sai trong cửa sổ 15 phút                           |
| `identity:login-lock:<type>:<email>:<ip>` | String     | Đang bị khóa đăng nhập (10 phút). IPv6 đổi `:` thành `-`  |
| `identity:profile:<type>:<id>`            | Hash       | Cache hồ sơ `/me` (1 giờ)                                 |

### 10.3 Schema và migration

- `synchronize: false` ở mọi nơi (`libs/configuration/src/lib/typeorm.options.ts`). Bật lên thì app của người đang chạy
  entity cũ có thể **xóa cột trên DB chung**.
- **Entity là chuẩn của schema** (`rules/doi-schema-db.md`): sửa entity → `npx nx run <app>:migration-generate --name=TenThayDoi`
  (TypeORM sinh file migration, đọc lại: chỉ có lệnh đúng thay đổi của mình) → thêm class vào `<APP>_MIGRATIONS` trong
  `core/database/data-source.ts` → báo nhóm → `npx nx run <app>:migrate`. **Không** sửa tay trên DB chung, **không** viết
  SQL migration tay (ngoại lệ: thứ decorator không tả được, như unique index trên `lower(...)`).
- Sinh xong, chạy lại `migration-generate` một lần nữa: phải báo "No changes in database schema were found" (entity khớp DB).
- Không sửa, đổi tên file migration đã chạy trên DB chung; sai thì sinh migration mới.
- Entity khai ở module dùng nó bằng `TypeOrmModule.forFeature([...])` (`autoLoadEntities: true`) **và** trong
  `<APP>_ENTITIES` của `data-source.ts` (thiếu thì generate không thấy bảng).
- Test migration chạy trên database `<service>_test` (hiện chỉ identity có `identity_test`; competition chưa có
  `competition_test` vì `competition_user` không có quyền tạo database, cần anhpd tạo).
- Chuỗi kết nối luôn đọc từ biến môi trường, không ghi cứng host, cổng hay tham số.

---

## 11. Môi trường dev và lệnh hay dùng

### 11.1 Máy dev không chạy DB

Cả nhóm nối thẳng tới DB, Redis, RabbitMQ trên VPS qua **Tailscale**. Máy chưa bật Tailscale sẽ gặp `ETIMEDOUT`.
Chuỗi kết nối nằm trong `apps/<app>/.env` (không commit), lấy mẫu từ `.env.example`:

| Biến (identity)                                       | Máy dev                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`                                        | `postgresql://identity_user:<mk>@<IP Tailscale>:5432/identity_db`    |
| `REDIS_URL`                                           | `redis://:<mk>@<IP Tailscale>:16382`                                 |
| `JWT_PRIVATE_KEY_PATH`, `JWT_PUBLIC_KEY_PATH`         | `keys/identity/jwt-*.pem` (sinh bằng `bash scripts/gen-jwt-keys.sh`) |
| `REFRESH_TOKEN_HMAC_KEY`                              | 64 ký tự hex: `openssl rand -hex 32`                                 |
| `TRUST_PROXY_HOPS`                                    | `1` (gọi qua gateway)                                                |
| `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD` | Chỉ cho lệnh seed (mật khẩu tối đa 72 byte)                          |

Mongo có **hai kiểu chuỗi kết nối** vì replica set tự giới thiệu thành viên là `mongodb:27017` (chỉ phân giải được trong
mạng Docker):

| Chạy ở đâu         | `MONGO_URL`                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Máy dev            | `mongodb://<user>:<pass>@<IP Tailscale>:27019/<db>?authSource=<db>&directConnection=true` |
| Container trên VPS | `mongodb://<user>:<pass>@mongodb:27017/<db>?authSource=<db>&replicaSet=rs0`               |

Khi đưa app lên Docker chỉ đổi giá trị biến môi trường, **không sửa code**.

### 11.2 Lệnh hay dùng (chạy trong `BE-Jujitsu/`)

```bash
npm install
npx nx serve identity                            # build rồi chạy một service
npx nx run-many -t serve -p gateway identity     # chạy nhiều service
npx nx graph                                     # xem đồ thị phụ thuộc
npx nx graph --print                             # in JSON các cạnh phụ thuộc
npx nx show project identity                     # xem task và cấu hình của project
npx nx run identity:migration-generate --name=Ten # sinh migration từ entity (đọc lại file sinh ra)
npx nx run identity:migrate                      # chạy migration (hỏi nhóm trước: DB chung); competition cũng có
npx nx run identity:seed                         # seed role + super admin (hỏi nhóm trước)
bash scripts/identity-smoke.sh                   # kiểm nhanh API identity đang chạy
npx nx reset                                     # xóa cache Nx khi nghi kết quả cũ
```

Chạy cả hệ thống ở máy dev: bật `gateway` (cổng 3100, vì FE chiếm 3000) cùng các service; mở Swagger chung tại
`http://localhost:3100/api/docs` (bấm **Authorize**, dán access token một lần). Trên VPS là `https://api.anhpddev.com/api/docs`.

Swagger: mỗi service gọi `setupSwagger(app, '<tên>')` sau `setGlobalPrefix`; DTO phải đặt tên `*.dto.ts`, entity `*.entity.ts`,
controller `*.controller.ts` để plugin `@nestjs/swagger/plugin` (bật trong `webpack.config.js`) tự sinh schema. Comment
`/** ... */` trên route và field thành mô tả.

### 11.3 Dữ liệu test

VPS là môi trường chung để làm bài tập lớn, **không có người dùng thật**. Smoke test, test tay, thử FE chạy thẳng vào DB
trên VPS và **dữ liệu test để lại**, không dọn. Tài khoản test: `user@gmail.com`, `user1@gmail.com`,
`user2@gmail.com`... mật khẩu `12345678`. Test có Redis thật của identity chạy ở database 14 và 15, app chạy ở database 0.
Hai người chạy test cùng lúc có thể làm đỏ test của nhau: chạy lại là được.

### 11.4 Task Nx

Plugin trong `nx.json` tự sinh `build`, `serve`, `test`, `lint`, `typecheck`. Task `test` có `dependsOn: ["^build"]`
(build lib trước). Chỉ thêm task riêng khi có việc riêng (như `migrate`, `seed`, `prune` của identity). Khi ghi đè
`dependsOn` mà muốn giữ phần đang có thì dùng `"..."`. Sự cố hay gặp: `rules/xu-ly-su-co.md`.

---

## 12. Build, CI/CD và deploy

> **Push lên `main` = deploy lên VPS thật.** `https://api.aixstar.bond` (FE, mobile gọi) chạy bản mới nhất của `main`.
> Tài liệu hạ tầng ghi thêm tên miền `api.anhpddev.com`.

### 12.1 Luồng

```text
push main
  │
  ▼
job "main"    format:check, lint, test, build, typecheck, e2e        (.github/workflows/ci.yml)
  │  đỏ → hai job sau bị bỏ qua, VPS giữ bản cũ
  ▼
job "images"  build 5 image (matrix: gateway, identity, competition, commerce, scoring)
  │           đẩy lên ghcr.io/anhpd05/be-jujitsu-<service>:latest và :<mã commit>
  ▼
job "deploy"  POST webhook Coolify (secrets COOLIFY_WEBHOOK, COOLIFY_TOKEN)
  │
  ▼
Coolify       đọc docker-compose.apps.yml từ GitHub, kéo image :latest, thay container (gián đoạn ~3 giây)
  │
  ▼
Traefik       https://api... → gateway:3000 → các service trong mạng Docker
```

PR chỉ chạy job `main`, không build image, không deploy.

### 12.2 Dockerfile (một file cho cả 5 service)

Hai tầng:

1. **build**: `npm ci`, rồi `nx run $APP:prune`. Task `prune` = build app + ghi `package.json` chỉ chứa thư viện app đó dùng
   - chép các lib `@org/*` nó import vào `dist/workspace_modules/`.
2. **run**: chỉ nhận `apps/$APP/dist`, `npm install --omit=dev` theo lockfile thu gọn (không dùng `npm ci`: lockfile do
   Nx prune sinh ra có thể đặt sai gói lồng nhau, xem chú thích trong `Dockerfile`), chạy bằng user `node` (không phải
   root): `node main.js`.

Image nền `node:24-bookworm-slim` (Debian, không dùng alpine vì `bcrypt` là module native). Image cuối không có source
`.ts`, devDependencies, `.env` hay `keys/`.

### 12.3 `docker-compose.apps.yml`

- Mọi service có `init: true` (tắt/gỡ container trong ~1 giây thay vì chờ 30 giây) và biến chung `TZ`, `NO_COLOR`.
- Mạng: `default` (Traefik gọi gateway qua đây) và `vijj-nw` (gọi DB bằng tên service như `postgresdb:5432`). **Gateway không
  vào `vijj-nw`.** Không container nào publish cổng ra ngoài VPS.
- Biến bí mật viết dạng `${TÊN:?}`; giá trị thật điền trong Coolify → Environment Variables, **không ghi vào git**.
  Identity cần: `IDENTITY_DATABASE_URL`, `IDENTITY_REDIS_URL`, `IDENTITY_REFRESH_TOKEN_HMAC_KEY`. Cặp khóa JWT nằm ở
  `/opt/vijj/keys/identity/` trên VPS, mount read-only vào `/run/keys`.
- Gateway gọi service bằng tên: `IDENTITY_URL=http://identity:3001`, `COMPETITION_URL=http://competition:3002`,
  `COMMERCE_URL=http://commerce:3004`, `JWKS_URL=http://identity:3001/api/.well-known/jwks.json`.

### 12.4 Khi thêm biến môi trường hoặc service

- Thêm biến cho service: thêm `${TÊN:?}` vào `docker-compose.apps.yml` **và** điền giá trị trong Coolify **trước khi**
  push. Thiếu thì deploy báo `required variable ... is missing a value`.
- Thêm app mới trong `apps/`: thêm tên vào `matrix.app` của job `images` và thêm service vào `docker-compose.apps.yml`
  (`init: true`, `networks: [default, vijj-nw]`, gọi DB bằng tên service).
- Không build image trên VPS, không bật Auto deploy của Coolify, không mở cổng app ra ngoài VPS.

### 12.5 Rollback và xem log

- Thường dùng: `git revert <commit hỏng>` rồi push; CI build lại và tự deploy.
- Cần đúng image cũ: trong compose đổi `:latest` thành `:<mã commit đầy đủ>`, push, xong đổi lại.
- Xem log từng service: `https://coolify.aixstar.bond` → `vijj` → `production` → `be-jujitsu`.
- Nút **Deploy** trên Coolify chỉ chạy lại image `:latest` đang có, **không** đưa code mới lên.

---

## 13. Quy trình thêm một tính năng mới

Ví dụ: thêm feature `tickets` vào `commerce`.

1. **Đọc luật** liên quan: `AGENTS.md`, `rules/cau-truc-app.md`, `rules/kien-truc-code.md`. Xem feature mẫu
   (`apps/identity/src/features/auth/`, `session/`) và `context.md` của chúng.
2. **Xác định feature** có thật sự mới không (có bảng/khóa riêng hoặc API riêng?) hay thuộc feature đã có.
3. **Dọn khung** (lần đầu của service): xóa `app/app.controller.ts`, `app.service.ts` mẫu; tạo `src/config/env.validation.ts`,
   `src/common/constants.ts`, `src/core/health/` theo mẫu identity.
4. **Dữ liệu**: viết entity (`extends TimestampedEntity`) vào `features/tickets/entities/` (hoặc schema Mongoose vào
   `schemas/`), thêm vào `data-source.ts`, rồi `migration-generate` và `migrate` theo mục 10.3. Giữ `synchronize: false`.
5. **Hai lớp**: `tickets.service.ts` (inject `Repository<Ticket>`) → `tickets.controller.ts`; DTO mỗi class một file trong
   `dto/`, dùng `class-validator`, có `/** mô tả */` và `@example "..."` cho Swagger.
6. **Khai quyền cho mọi route**: `@Public()`, `@UserRoute()` hoặc `@AdminRoute('<MÃ>')`. Quên thì route trả 403. Route
   admin mới: thêm mã vào `libs/contracts/src/lib/permissions.ts` (path dạng `/<service>/admin/...`, `requires` đủ
   bắc cầu), service kiểm khớp lúc khởi động, rồi khởi động lại identity để ghi quyền vào bảng.
7. **Module**: một `tickets.module.ts`, import vào `app/app.module.ts`. Service phải đăng ký `AccessTokenVerifier` và
   `APP_GUARD` (xem mục 6.6) nếu chưa có.
8. **Gateway**: service mới thì thêm 1 mục vào `SERVICE_ROUTES` (`apps/gateway/src/features/proxy/services.ts`), biến
   `<SERVICE>_URL` vào `config/env.validation.ts` của gateway và vào compose. Trong service gọi `setupSwagger`, bật plugin
   `@nestjs/swagger/plugin` ở `webpack.config.js` và đặt `"emitDeclarationOnly": false` ở `tsconfig.app.json`.
9. **Import lib**: theo từng file (`@org/guards/auth.guard`); khai `@org/<lib>` trong `package.json` của app, `npm install`,
   `npx nx sync`.
10. **Biến môi trường mới**: thêm `${TÊN:?}` vào `docker-compose.apps.yml` và điền Coolify trước khi push (mục 12.4).
11. **Viết `context.md`** của feature (tối đa 30 dòng); nếu có logic dễ sai thì thêm `*.spec.ts` cạnh file.
12. **Kiểm tra trước commit** (bắt buộc):

    ```bash
    npx nx sync:check
    npx nx run-many -t lint test build typecheck      # hoặc: npx nx affected -t lint test build typecheck
    npx nx graph --print                              # khi đổi phụ thuộc
    ```

    Kèm: không tắt rule lint, không xóa test kiểm hành vi thật để qua; không có `src/index.ts` trong lib; không commit
    `dist/`, `node_modules/`, `.nx/cache`, `.env`, `keys/`; không có secret trong diff.

13. **Commit** theo Conventional Commits, tách code (`feat`, `fix`, `refactor`) riêng với tài liệu (`docs`); file do
    generator sinh riêng với phần sửa tay. Nhớ: merge vào `main` là deploy.

Tạo app hoặc lib mới bằng generator: `rules/tao-app.md` (chạy `--dry-run` trước, không tạo e2e), `rules/tao-lib.md`.

---

## 14. Nên làm và không nên làm

**Nên**

- Đọc file `rules/` tương ứng trước khi làm việc thuộc danh mục đó (bảng ở mục 15).
- Chạy `npx nx sync:check` và `npx nx run-many -t lint test build typecheck` trước mỗi commit.
- Báo nhóm khi sửa schema trên DB chung, rồi sửa entity cho khớp.
- Đặt hằng số vào `common/constants.ts`; tên biến, hàm đầy đủ nghĩa; comment đầu hàm bằng tiếng Việt.
- Khi báo lỗi FE, kèm `requestId` (header `x-request-id`) để tra log.

**Không**

- `DROP`, `TRUNCATE`, xóa hàng loạt, hoặc sửa dữ liệu của người khác trên DB chung khi chưa hỏi.
- Bật `synchronize: true`; sửa schema tay (pgAdmin, psql) hoặc viết SQL migration tay thay vì để TypeORM sinh.
- Bọc `Repository<T>` bằng lớp repository riêng; xóa cứng dữ liệu nghiệp vụ (dùng `softDelete()`).
- Import `@org/<lib>` (cả gói); import code của service khác; thêm `paths` vào `tsconfig.base.json`.
- Dùng `any`, `as T` để im lỗi, `interface` + `@Inject('chuỗi')` thay cho `abstract class`.
- Ghi mật khẩu, chuỗi kết nối thật, khóa vào git (kể cả `.env.example`, compose, tài liệu).
- Build image trên VPS, bật Auto deploy của Coolify, mở cổng DB hay app ra Internet (mọi cổng DB chỉ bind IP Tailscale;
  `redis-scoring`, `redis-commerce`, `redis-competition` cố ý không có mật khẩu nên lộ ra là ai cũng đọc ghi được).
- Đặt `TRUST_PROXY_HOPS=true`: khi đó app tin IP client tự ghi.
- Với RabbitMQ: dùng `nack(msg, false, true)` cho lỗi hạ tầng (giao lại hàng trăm lần không vào DLQ); dùng `reject(msg, true)`.

---

## 15. Bản đồ tài liệu

| Khi nào                                                                                                             | Đọc file                                       |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Tổng quan, kiến trúc, cách chạy, Swagger, gateway                                                                   | `README.md`                                    |
| Quy tắc chung, đặt tên, comment, DB chung, deploy                                                                   | `AGENTS.md`                                    |
| Viết entity, service, controller; hợp đồng app ↔ lib                                                                | `rules/kien-truc-code.md`                      |
| Thêm, sửa bảng, cột, index; sinh và chạy migration                                                                  | `rules/doi-schema-db.md`                       |
| Nối FE với API competition (route, body, lỗi, đổi từ mock)                                                          | `Docs/api-competition.md`                      |
| Tạo feature, đặt file vào app                                                                                       | `rules/cau-truc-app.md`                        |
| `nx g @nx/nest:application`, thêm service                                                                           | `rules/tao-app.md`                             |
| `nx g @nx/js:library` / `@nx/nest:library`, sửa `package.json` của lib                                              | `rules/tao-lib.md`                             |
| Import `@org/*`, thêm/bỏ dependency                                                                                 | `rules/import-phu-thuoc.md`                    |
| Sửa `targets`, `targetDefaults`, `dependsOn`                                                                        | `rules/task.md`                                |
| `.env`, chuỗi kết nối, RabbitMQ, deploy Coolify, lỗi hạ tầng hay gặp                                                | `rules/ha-tang-docker.md`                      |
| Trước **mọi** commit                                                                                                | `rules/truoc-commit.md`                        |
| Nx chạy sai, cache, import lỗi                                                                                      | `rules/xu-ly-su-co.md`                         |
| Hiểu workspace, project, webpack, liên kết lib                                                                      | `Docs/bai-1.md`                                |
| Hiểu import theo từng file, `exports`, `dist` vs `src`                                                              | `Docs/bai-2.md`                                |
| Thiết kế chi tiết (yêu cầu, dữ liệu từng service, giao tiếp, saga, xác thực, cấu trúc mã nguồn, Docker, quyết định) | `Docs/archive/00..08-*.md`                     |
| Hiểu một feature đang làm gì                                                                                        | `apps/<app>/src/features/<feature>/context.md` |
| Hình kiến trúc tổng thể                                                                                             | `Docs/images/kien-truc-tong-the.png`           |

---

## 16. Điểm cần lưu ý

1. **Phần lớn nghiệp vụ chưa viết.** `gateway`, `identity` có code thật; `competition` đã có CLB, VĐV, loại hình, giải, hạng mục, đăng ký, sơ đồ, trận, lịch theo sàn và hợp đồng S1/E1 với scoring (chưa có cân, chấm điểm); `commerce` mới có cửa hàng,
   `scoring` mới có vai writer (chưa có venue, live); `libs/constants`, `utils`, `decorators`, `interceptors` còn rỗng. Khi viết các phần này bạn là
   người đặt khuôn mẫu đầu tiên, nên bám sát identity và hỏi nhóm khi chưa rõ.
2. **Tham chiếu ngoài repo.** `rules/kien-truc-code.md` và `rules/cau-truc-app.md` lấy mẫu từ dự án MMA của anhpd (đường
   dẫn `G:\Other computers\...` trên máy anhpd); `rules/ha-tang-docker.md` nhắc tài liệu `Insigh/05-...` ở thư mục
   `BTL-vijj`. Hai nguồn này **không có trong repo**; đọc mô tả "khác MMA" trong rules là đủ, cần mẫu thì xin anhpd.
3. **Mâu thuẫn nhỏ trong rules.**
   - Test: `AGENTS.md` (hạn chế `.spec.ts`) so với `rules/truoc-commit.md` (code mới có spec) — xem mục 9.4.
   - Vị trí entity: `rules/tao-lib.md` nhắc `apps/<app>/src/modules/<module>/entities/`, còn `rules/cau-truc-app.md` và code
     thật dùng `src/features/<feature>/entities/`. **Theo `features/`.**
4. **Prefix API không đồng nhất.** Identity còn prefix `api` (gateway bỏ `/identity` bằng cờ `stripName`); competition và
   commerce đã dùng `api/<service>`. Service mới dùng `api/<service>`.
5. **Tên miền.** Tài liệu ghi cả `api.aixstar.bond` và `api.anhpddev.com` (chuyển dần sang `anhpddev.com`); README còn ghi
   cổng 3000/3100 tùy môi trường. Hỏi nhóm miền nào là chính khi cần cấu hình FE.
6. **Identity vẫn dùng Lua** cho phiên và khóa đăng nhập, trái luật 8 (Redis lệnh tường minh). Đây là ngoại lệ đã ghi nhận,
   đừng "sửa cho đúng luật" mà không đọc `rules/kien-truc-code.md` mục "Ngoại lệ đã biết" (đổi refresh token phải giữ
   Lua hoặc WATCH vì hai tab làm mới cùng lúc cần đúng 1 `ROTATED` + 1 `GRACE`).
7. **Một số file chưa được tài liệu này mô tả vì chưa đọc**: `.github/agents`, `.github/prompts`, `.github/skills` (cấu hình
   cho agent), nội dung `Docs/archive/*`, và code của `docker-compose.infra.yml` ngoài phần Postgres/Mongo. Cần thì mở
   trực tiếp.
8. **README mô tả đích đến, không phải hiện trạng.** Các con số năng lực (800.000 tài khoản, 16.000 người đồng thời), mô
   hình N+1 (12 instance), nginx, Google Cloud là **thiết kế**; môi trường hiện tại là VPS + Coolify + Traefik, mỗi service
   một container.
