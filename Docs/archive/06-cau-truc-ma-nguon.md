# 06 — Cấu trúc mã nguồn

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Backend đặt trong `BE-Jujitsu/`, dùng **Nx monorepo** (theo khung của khóa einvoice). Mỗi service
là một app NestJS độc lập, chạy và build riêng; mã dùng chung nằm trong `libs/`.
Thư viện truy cập dữ liệu và phiên bản nền là quyết định D15, D33 ở [08](08-quyet-dinh-va-gioi-han.md).

> **Giai đoạn tham khảo, chưa phải chuẩn.** Tài liệu này do AI soạn từ báo cáo giữa kì, dùng để tra cứu khi code.
> Phần `libs/` (cập nhật 13/11/2026) lấy theo cách chia lib của khung einvoice (`einvoice-backend/libs/`) rồi đối chiếu
> với kiến trúc; nhóm sẽ chốt khi viết code. Code thật và quyết định của nhóm khác tài liệu thì sửa tài liệu theo code.

## Cây thư mục cấp hệ thống

```text
BE-Jujitsu/
├── apps/
│   ├── gateway/            # API Gateway: verify JWT, proxy HTTP/WS, rate limit, timeout
│   ├── identity/           # Tài khoản, vai trò, quyền, JWT
│   ├── competition/        # Giải đấu, VĐV, sơ đồ, lịch, kết quả, nội dung
│   ├── scoring/            # Một app/image, ba vai trò (writer, live, venue) chọn bằng cấu hình: V, chấm điểm, PIN, socket, outbox E1, laptop sân
│   └── commerce/           # Vé, shop, thanh toán SePay, saga, đối soát
├── libs/                   # Giai đoạn tham khảo, xem mục "libs/ — mã dùng chung"
│   ├── constants/          # Tên message TCP, tên queue, vai trò, danh mục quyền, mã lỗi, mốc timeout
│   ├── contracts/          # Kiểu dữ liệu giữa service: request/response S1, S2; envelope E1, E2; JwtPayload; body lỗi
│   ├── configuration/      # Đọc và kiểm biến môi trường; cấu hình TCP client, RabbitMQ, TypeORM, Mongo, Redis
│   ├── guards/             # JwtGuard, PermissionGuard
│   ├── decorators/         # @Public(), @CurrentUser()
│   ├── interceptors/       # Bắt lỗi, trả body lỗi chuẩn; log lời gọi TCP
│   ├── middlewares/        # Gắn correlationId, log request
│   ├── utils/              # withTimeout(), phân trang
│   └── messaging/          # Kết nối RabbitMQ, publisher confirm, helper consumer idempotent
├── docker/
│   ├── postgres/init/      # Script .sh tạo 3 database và 3 user riêng (file .sql không thay được biến mật khẩu)
│   ├── mongo/init/         # Script tạo 2 user: scoring_db và competition_content_db (readWrite trên DB của mình)
│   ├── rabbitmq/           # 20-memory.conf: ngưỡng bộ nhớ tuyệt đối 300 MiB (mặc định tính theo RAM của máy, không theo mem_limit)
│   └── redis/              # Cấu hình redis-scoring (AOF appendfsync always)
├── keys/                   # Cặp khóa JWT dev (gitignore)
├── docker-compose.yml      # Toàn hệ thống: nginx, Web quản trị, gateway, 4 service, hạ tầng; profile venue cho laptop sân (có build: và image:)
├── docker-compose.infra.yml# Chỉ hạ tầng, dùng khi dev (app chạy trên máy)
├── nx.json
├── package.json
└── tsconfig.base.json
```

## Cấu trúc bên trong từng app

**Web quản trị (Next.js)** là ứng dụng riêng, có Dockerfile riêng, cổng 3100 (đề xuất mới), gọi API qua `api.` → `gateway`, không gọi thẳng service. Báo cáo chưa chốt thư mục mã nguồn của Web quản trị trong monorepo nên cây dưới không vẽ.

### `apps/gateway`

```text
apps/gateway/src/
├── main.ts                     # Khởi động, gắn middleware theo thứ tự: rate limit -> verify JWT (hoặc token thiết bị cho kênh V) -> proxy
├── app.module.ts
├── config/routes.config.ts     # Bảng định tuyến: /api/<service>/** -> URL service (đọc từ env: IDENTITY_URL, COMPETITION_URL, COMMERCE_URL, SCORING_WRITER_URL, SCORING_LIVE_URL)
├── auth/jwt-verify.middleware.ts # Chỉ kiểm tra chữ ký + hạn; không kiểm tra quyền. Kênh V: kiểm token thiết bị (DEVICE_TOKEN); writer kiểm thiết bị được gán sân và người thao tác hoặc phiên mà venue đã xác thực bằng PIN
├── proxy/proxy.middleware.ts   # http-proxy-middleware: bỏ tiền tố, proxyTimeout 10s, proxy WebSocket
└── health/health.controller.ts
```

Gateway **không có** thư mục `modules/` nghiệp vụ, không có DTO, không gọi TCP. Gateway chuyển nguyên IPN SePay (`/api/commerce/payments/sepay/ipn`) tới `commerce`; việc kiểm `X-Secret-Key` nằm ở `commerce`, không nằm ở gateway.

### `apps/identity`

```text
apps/identity/
└── src/
    ├── main.ts
    ├── migrate.ts              # Bước deploy riêng: chạy migration còn thiếu rồi thoát (xem 07)
    ├── app.module.ts
    ├── config/env.validation.ts # Chọn nhóm biến môi trường từ libs/configuration (PORT, DATABASE_URL)
    ├── health/health.controller.ts
    ├── database/               # identity_db qua TypeORM; cấu hình kết nối ở libs/configuration/typeorm.options.ts
    │   ├── data-source.ts      # Chỉ cho CLI của TypeORM (sinh migration); import từng entity từ modules/*/entities
    │   ├── migrations/         # index.ts đăng ký từng migration bằng import, không dùng glob
    │   └── seed.ts             # Nạp roles + permissions từ libs/constants
    └── modules/                # Mỗi module giữ entity của mình (xem "Cấu trúc một module nghiệp vụ")
        ├── auth/               # Đăng nhập, làm mới, đăng xuất; TokenService ký RS256
        ├── users/              # entities/user.entity.ts
        ├── roles/              # entities/role.entity.ts
        └── permissions/        # entities/permission.entity.ts; đọc danh mục, gán quyền cho vai trò
```

### `apps/competition`

```text
apps/competition/
└── src/
    ├── main.ts                 # Hybrid app: HTTP :3002 + TCP :4002
    ├── migrate.ts              # Migration của competition_db
    ├── app.module.ts
    ├── database/               # competition_db qua TypeORM, cùng bố cục với identity
    ├── modules/
    │   ├── clubs/  coaches/  athletes/  referees/
    │   ├── events/  matchdays/  mats/  categories/
    │   ├── registrations/  weigh-ins/
    │   ├── brackets/           # Sinh sơ đồ loại trực tiếp, BYE, đưa người thắng vào vòng sau
    │   ├── schedule/           # Xếp trận theo ngày và thảm; schedule_drafts (JSONB + version, khóa lạc quan); chốt lịch trong một transaction rồi chụp bản đã công bố
    │   ├── assignments/        # Phân công trọng tài chính (ghi nhận), Trọng tài của thảm và ghế giám định
    │   ├── results/            # Áp dụng kết quả, result_conflicts, huy chương, xếp hạng (tính khi đọc)
    │   └── content/            # Bài viết, video, banner. MongoDB competition_content_db (schema Mongoose) giữ articles, published_schedules; video, banner giữ ở PostgreSQL (xem 02)
    └── messaging/
        ├── tcp/match.tcp-controller.ts       # S1a match.start, S1b match.abort
        ├── tcp/matchday.tcp-controller.ts    # S2 matchday.get
        ├── consumers/match-finished.consumer.ts   # E1
        └── publishers/matchday-changed.relay.ts # (tên tệp đề xuất) E2 qua outbox: ghi trạng thái + dòng outbox trong competition_db, relay phát và chỉ đánh dấu đã gửi sau khi broker xác nhận (5s)
```

### `apps/scoring`

Một app, một image, **ba vai trò** (writer, live, venue). Vai trò được chọn bằng cấu hình khi khởi động; mỗi vai trò chỉ nạp module cần thiết. Tên thư mục con dưới đây là đề xuất, chưa chốt trong báo cáo.

```text
apps/scoring/
└── src/
    ├── main.ts                 # Khởi động theo cấu hình vai trò: writer :3005, live :3003 (Socket.IO), venue (cổng LAN của laptop sân)
    ├── app.module.ts           # Nạp module theo vai trò
    ├── domain/                 # Luật Jujitsu thuần, không phụ thuộc NestJS/Redis (dễ test)
    │   ├── scoring-rules.ts    # Bảng điểm từng loại đòn, cảnh cáo, điều kiện thắng
    │   └── timer.ts            # Tính thời gian còn lại từ startedAt + elapsedMs
    ├── modules/
    │   ├── pin/                # Tạo PIN, nộp PIN, duyệt ghế
    │   ├── judge-session/
    │   ├── matches/            # Mở trận (gọi S1a kèm openId), hủy (S1b), chốt kết quả; giữ schemas/match-score.schema.ts
    │   │                       # (scoring_db.match_scores); scorecards, intake ghi vào hồ sơ trận qua MatchesService
    │   ├── intake/             # Writer: nhận kênh V, bỏ trùng theo số thứ tự (redis-scoring), đối chiếu số thứ tự từng ghế trước khi duyệt hiệp
    │   ├── coordination/       # Writer: bản ghi điều phối {matchId, openId, state} ở redis-scoring; job thử lại S1b khi chờ hủy
    │   ├── scorecards/         # Phiếu từng ghế, duyệt hiệp, checkpoint hiệp vào MongoDB w:majority
    │   ├── timer/
    │   └── audit/
    ├── pubsub/                 # Writer publish snapshot đầy đủ của thảm; live subscribe (Redis pub/sub)
    ├── realtime/scoring.gateway.ts       # Live: Socket.IO chỉ WebSocket, phòng khán giả; không ghi dữ liệu
    ├── venue/                  # Vai trò venue (laptop sân, redis-venue)
    │   ├── day-package/        # Gói ngày có chữ ký: trận, VĐV, trọng tài, tài khoản Trọng tài (mã băm mật khẩu), danh sách mã băm PIN giám định; kiểm PIN offline (5 phút)
    │   ├── referee-auth/       # Cổng Trọng tài: đăng nhập email + mật khẩu so với gói ngày, phiên trong redis-venue
    │   ├── debt-queue/         # Hàng nợ (S1 nợ trước, rồi thao tác theo thứ tự), mở tạm khi mất mạng hoặc 3s không trả lời
    │   └── sync.worker.ts      # Worker 8s gửi lại qua V (5s mỗi lần), xóa nợ đến số thứ tự writer ack
    ├── outbox/result-republisher.ts      # Writer: mỗi 10s gửi lại E1 chưa được xác nhận (resultPublished=false)
    └── clients/competition.client.ts     # Bọc TCP client S1 + withTimeout(3000); không dùng ở vai trò venue
```

Laptop sân **không gọi S1 trực tiếp**: S1 nợ đi qua kênh V lên writer, writer gọi competition trong mạng backend.

### `apps/commerce`

```text
apps/commerce/
└── src/
    ├── main.ts                 # HTTP :3004
    ├── migrate.ts              # Migration của commerce_db
    ├── app.module.ts
    ├── database/               # commerce_db qua TypeORM, cùng bố cục với identity
    ├── modules/
    │   ├── ticket-types/  ticket-orders/  tickets/  checkin/
    │   ├── products/  shop-orders/
    │   ├── payments/           # Ghi nhận thanh toán SePay; chống trùng bằng transaction.id UNIQUE
    │   └── refunds/
    ├── sagas/
    │   ├── ticket-purchase.saga.ts
    │   └── shop-order.saga.ts
    ├── integrations/sepay/     # Ký form checkout (HMAC), kiểm IPN bằng header X-Secret-Key (so sánh chống timing attack), gọi tra cứu/hủy/void đơn (timeout 5s, hàng đợi nền)
    ├── messaging/consumers/matchday-changed.consumer.ts  # E2: kiểm messageId UNIQUE + version ngày, ack sau commit
    ├── jobs/
    │   ├── expire-pending-orders.job.ts  # Mỗi phút hủy đơn quá hạn, nhả chỗ, xếp lệnh hủy SePay vào hàng đợi
    │   └── reconcile-payments.job.ts     # (tên tệp đề xuất) Mỗi 15 phút đối soát qua API SePay, quét cả đơn CANCELLED (nhánh PAID_LATE)
    └── clients/competition.client.ts     # S2 + withTimeout(3000)
```

## Cấu trúc một module nghiệp vụ

Áp dụng cho mọi module trong `modules/` của identity, competition, commerce, scoring. Một module giữ một nhóm bảng
(bảng chính kèm bảng con của nó) cùng mọi thứ dùng tới nhóm bảng đó: controller, service, DTO, entity.

```text
modules/shop-orders/
├── shop-orders.module.ts             # TypeOrmModule.forFeature([ShopOrder, ShopOrderItem]); exports: [ShopOrdersService] khi module khác cần
├── shop-orders.controller.ts         # Chỉ nhận request, validate DTO, gọi service. Không có nghiệp vụ
├── shop-orders.admin.controller.ts   # (khi cần) Route quản trị tách riêng, guard riêng
├── shop-orders.service.ts            # Nghiệp vụ. @InjectRepository(ShopOrder) dùng thẳng; DataSource.transaction() khi ghi nhiều bảng. Không đụng req/res
├── dto/
│   ├── create-shop-order.dto.ts      # class-validator
│   └── shop-order.response.ts
├── entities/                         # Entity TypeORM của module này (MongoDB: schemas/)
│   ├── shop-order.entity.ts
│   └── shop-order-item.entity.ts
├── utils/shop-order-state-machine.ts # (khi cần) Hàm thuần, test không cần NestJS
└── shop-orders.service.spec.ts       # Test hành vi của service; mock Repository qua getRepositoryToken(ShopOrder)
```

- **Không có lớp repository:** không `*.repository.ts`, không interface repository, không base service/repository dùng
  chung. Mỗi service gắn cố định một kho (R4) nên lớp trừu tượng để đổi DB không có tác dụng. Truy vấn dài thì tách hàm
  private hoặc file `*.queries.ts` trong module.
- **Mỗi bảng thuộc đúng một module.** Module khác cần dữ liệu thì gọi service mà module chủ export, không inject
  `Repository` của bảng đó. Ngoại lệ: quan hệ TypeORM (`@ManyToMany(() => Role)`) phải import class entity của module kia.
- **Không barrel** (`entities/index.ts`). `src/database/data-source.ts` và `migrate.ts` import từng entity, không dùng
  glob (webpack gộp code vào một file nên glob không tìm thấy gì).
- **MongoDB:** thay `entities/` bằng `schemas/` (`MongooseModule.forFeature`), service dùng `@InjectModel` thẳng.

Phần có nhiều luật (`scoring/domain`, `competition/modules/brackets`, `weigh-ins`) được phép tách thêm lớp domain thuần
theo gợi ý của domain-driven-hexagon. Các module CRUD giữ khuôn trên, không thêm lớp trừu tượng.

## `libs/` — mã dùng chung

> **Giai đoạn tham khảo, chưa phải chuẩn.** Danh sách dưới đây chia theo khung einvoice của thầy
> (`einvoice-backend/libs/`, 12 lib), giữ những lib hợp với kiến trúc ViJJ. **Đã tạo khung đủ 9 lib** trong
> `BE-Jujitsu/libs/` (13/11/2026, scope `@org`, mỗi lib build được ra `dist/`); mới là file mẫu của generator, chưa có
> code thật và chưa app nào khai dùng. Chưa ghi vào [08](08-quyet-dinh-va-gioi-han.md) vì chưa chốt.

| Lib | Generator | Nội dung | Ai dùng | Lib tương ứng ở einvoice |
|---|---|---|---|---|
| `constants` | `@nx/js:library` | Tên message TCP (`match.start`, `match.abort`, `matchday.get`), tên queue (`competition.match-finished`, `commerce.matchday-changed`, DLQ), `roles.ts`, `permissions/catalog.ts`, mã lỗi (ví dụ `SOLD_OUT`), mốc timeout (3 s, 8 s, 10 s) | Mọi app | `constants` |
| `contracts` | `@nx/js:library` | Chỉ **kiểu dữ liệu**: request/response S1, S2; envelope E1, E2; `JwtPayload`; body lỗi chuẩn `{ code, message, correlationId }`. Dạng bao ngoài của response thành công chưa chốt | Mọi app | `interfaces` |
| `configuration` | `@nx/nest:library` | Đọc và kiểm biến môi trường; cấu hình TCP client (competition :4002), RabbitMQ, TypeORM, Mongo, Redis | Mọi app | `configuration` |
| `guards` | `@nx/nest:library` | `JwtGuard` (verify RS256 bằng public key), `PermissionGuard` | identity, competition, scoring, commerce | `guards` |
| `decorators` | `@nx/nest:library` | `@Public()`, `@CurrentUser()` | identity, competition, scoring, commerce | `decorators` |
| `interceptors` | `@nx/nest:library` | Bắt lỗi HTTP và RPC, trả body lỗi chuẩn; log lời gọi TCP | identity, competition, scoring, commerce | `interceptors` |
| `middlewares` | `@nx/nest:library` | Gắn `correlationId`, log request | Mọi app | `middlewares` |
| `utils` | `@nx/js:library` | `withTimeout()`, phân trang | identity, competition, scoring, commerce | `utils` |
| `messaging` | `@nx/nest:library` | Module RabbitMQ, `PublisherService` có confirm, helper consumer ack sau commit | competition, scoring, commerce | `kafka` (einvoice dùng Kafka, ViJJ dùng RabbitMQ) |

Chọn generator theo **code của lib có dùng decorator của Nest không** (`@Injectable()`, `@Module()`, `@Catch()`), không
theo "có logic hay không". `@nx/nest:library` gọi lại `@nx/js:library` rồi bật thêm `experimentalDecorators`,
`emitDecoratorMetadata` trong `tsconfig.lib.json` (Nest cần để tiêm phụ thuộc) và sinh `<tên>.module.ts`. Ví dụ
`withTimeout()` có logic nhưng là hàm thường nên ở `utils` (`@nx/js`); `PermissionGuard` có `@Injectable()` nên ở
`guards` (`@nx/nest`). Lib `@nx/nest` tạo với `--buildable` để có bước build ra `dist/` giống lib `@nx/js` (`--bundler=tsc`).

Lệnh đã dùng để tạo (chạy trong `BE-Jujitsu/`):

```bash
npx nx g @nx/js:library   libs/constants     --name=constants     --importPath=@org/constants     --bundler=tsc --unitTestRunner=jest --linter=eslint
npx nx g @nx/js:library   libs/utils         --name=utils         --importPath=@org/utils         --bundler=tsc --unitTestRunner=jest --linter=eslint
npx nx g @nx/nest:library libs/<tên>         --name=<tên>         --importPath=@org/<tên>         --buildable --strict --target=es2021 --unitTestRunner=jest --linter=eslint
# <tên>: configuration, guards, decorators, interceptors, middlewares, messaging
```

`contracts` có từ trước, tên project Nx vẫn là `@org/contracts` (chưa đặt `nx.name`); các lib khác dùng tên ngắn.

**Không chép từ einvoice:**

| Lib einvoice | Lý do |
|---|---|
| `entities` | Entity TypeORM dùng chung là *Shared Database*: nhiều service phụ thuộc một bảng, thành distributed monolith (trái R4). Entity nằm trong `modules/<module>/entities/` của từng app |
| `schemas` | Cùng lý do: `scoring_db` và `competition_content_db` thuộc hai service khác nhau |
| `observability` | Tracing, metrics, Loki không thuộc phạm vi (xem [08](08-quyet-dinh-va-gioi-han.md) "Không thuộc phạm vi") |

**Cách nối lib với app khác einvoice.** einvoice dùng path alias trong `tsconfig.base.json` (`@common/<lib>/*`, import
thẳng tới từng file). `BE-Jujitsu` dùng kiểu mặc định của Nx 24 (TS solution): mỗi lib có `package.json` riêng
(`"name": "@org/<lib>"`), app khai `"@org/<lib>": "*"` trong `dependencies`, `npm install` tạo liên kết. Tên project Nx
đặt ngắn bằng `"nx": { "name": "<lib>" }`, giống `identity` và `gateway`.

**Quy ước import (13/11/2026): theo từng file, không dùng barrel `index.ts`.** Viết
`import { TCP_SERVICES } from '@org/configuration/tcp.config'`: Node chỉ nạp đúng file đó (barrel nạp mọi file nó
export, kéo theo thư viện nặng như `typeorm`, `amqplib` vào service không dùng tới), và nhìn import là biết file nằm ở
`libs/configuration/src/lib/tcp.config.ts`. Mỗi lib khai `exports` `"./*"` trỏ `src/lib/*.ts` (editor, điều kiện
`@org/source`) và `dist/lib/*.js` (Node); lib không có `src/index.ts`, import `@org/<lib>` trần bị chặn
(`ERR_PACKAGE_PATH_NOT_EXPORTED`). Đã thử với `identity` → `@org/configuration/tcp.config`: typecheck, build, chạy
`node dist/main.js` và `nx graph` đều đạt (chi tiết ở `BE-Jujitsu/Docs/bai-2.md` mục 2).

## Luật phụ thuộc (bắt buộc, kiểm tra bằng lint)

Dùng rule `@nx/enforce-module-boundaries` với tag cho từng project:

| Được import | Không được import |
|---|---|
| App → `libs/*` | App → app khác (ví dụ `scoring` import code của `competition`) |
| Lib → lib khác | Lib → app |
| `scoring` → `libs/contracts` để biết kiểu của `match.start` | `scoring` → `competition/modules/...` |

Luật này đảm bảo các service chỉ biết nhau qua `libs/contracts` và `libs/constants`, không âm thầm dính vào nhau thành
distributed monolith.

## Quy ước code

| Chủ đề | Quy ước |
|---|---|
| Tên file | kebab-case, hậu tố theo vai trò: `.controller.ts`, `.service.ts`, `.entity.ts`, `.schema.ts`, `.dto.ts`, `.consumer.ts`, `.saga.ts` |
| Comment | Tiếng Việt có dấu, giải thích **vì sao**, không lặp lại code. Mỗi file lớn có comment đầu file nói file làm gì |
| Emoji | Không dùng ở bất kỳ đâu |
| Response | Lỗi đi qua interceptor trong `libs/interceptors`, không tự `res.json` |
| Lỗi | Mã lỗi khai báo tập trung trong `libs/constants`; không ném chuỗi tự do |
| Lời gọi ra ngoài | Luôn qua `withTimeout()` hoặc client có timeout cấu hình sẵn |
| Redis | Mọi key có tiền tố theo service (`scoring:`, `commerce:`), khai báo tập trung trong file `redis-keys.ts` của app |
| Test | `*.spec.ts` cạnh file được test; test hành vi người dùng thấy được, không test code nối dây |

## Cổng và tiền tố đường dẫn

Phía trước API Gateway là **nginx** (cổng 80/443, certbot cấp chứng chỉ): tên miền `app.` vào Web quản trị, `api.` vào `gateway`. Chỉ nginx mở cổng ra Internet; các cổng trong bảng dưới là cổng nội bộ trong mạng Docker, không publish.

| App | Cổng HTTP | Cổng khác | Gateway chuyển từ |
|---|---|---|---|
| `nginx` | 80, 443 (public) | — | `app.<tên miền>` → Web quản trị; `api.<tên miền>` → `gateway` |
| `gateway` | 3000 (nội bộ, sau nginx) | — | — |
| `identity` | 3001 | — | `/api/identity/**` |
| `competition` | 3002 | TCP 4002 | `/api/competition/**` |
| `scoring` vai trò live | 3003 | Socket.IO cùng cổng (chỉ WebSocket) | `/socket.io/**` và các GET đọc snapshot dưới `/api/scoring/**` |
| `commerce` | 3004 | — | `/api/commerce/**`, gồm IPN SePay `/api/commerce/payments/sepay/ipn` |
| `scoring` vai trò writer | 3005 (**đề xuất mới**) | — | `/api/scoring/**` (các endpoint ghi, kênh V của laptop sân) |
| Web quản trị (Next.js) | 3100 (**đề xuất mới**) | — | Không qua gateway; nginx chuyển từ `app.` |

Gateway bỏ tiền tố `/api/<service>` trước khi chuyển, nên route trong service bắt đầu từ `/`. Ví dụ IPN: đường dẫn công khai `POST /api/commerce/payments/sepay/ipn` thành `POST /payments/sepay/ipn` trong `commerce`. Gateway chỉ chuyển nguyên body và header `X-Secret-Key`, không xử lý nghiệp vụ.

Báo cáo chốt: endpoint ghi của scoring (POST) do writer phục vụ, `GET /matches/:id/snapshot` do live phục vụ. Cách gateway tách `/api/scoring/**` giữa hai vai trò (theo phương thức và đường dẫn) chưa được báo cáo chốt chi tiết; hai địa chỉ đích được cấu hình bằng `SCORING_WRITER_URL` và `SCORING_LIVE_URL` (xem [07](07-trien-khai-docker.md#biến-môi-trường)).
