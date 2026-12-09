# Cấu trúc code trong một app (service NestJS)

Áp dụng cho mọi app trong `apps/`: `identity`, `gateway`, `competition`, `commerce`, `scoring`, và app thêm sau. Đọc
trước khi tạo feature, thêm file vào app hoặc tạo app mới. Lớp nào làm gì (controller → service dùng thẳng
`Repository<Entity>`, `abstract class`, không `any`) xem [kien-truc-code.md](kien-truc-code.md); file này chỉ nói **đặt code ở đâu**.

Mẫu tham khảo: `src/features/` của dự án MMA (`backend-nestjs`, máy anhpd:
`G:\Other computers\My Laptop\D\Ki2Nam3\KienTrucVaThietKePhanMem\backend-nestjs`). Làm theo cách chia của MMA, trừ chỗ
ghi "khác MMA" bên dưới (MMA là một app, BE-Jujitsu là nhiều service).

## 1. Cây chuẩn một app

```text
apps/<app>/src/
├── main.ts                    # khởi động: prefix /api, Swagger, middleware, listen
├── app/app.module.ts          # module gốc: ConfigModule, kết nối DB/Redis, import các feature, guard toàn app
├── assets/                    # file tĩnh chép nguyên vào bản build (Nx sinh sẵn, có thể chỉ có .gitkeep)
├── config/
│   └── env.validation.ts      # kiểm biến môi trường của app (hàm dựng chung ở libs/configuration)
├── common/                    # chỉ app này dùng, nhiều feature cùng dùng
│   ├── constants.ts           # thời hạn, giới hạn, tên khóa Redis, tên cookie
│   ├── utils.ts               # hàm thuần nhỏ (sinh id, chuẩn hóa email…)
│   └── validators.ts          # decorator class-validator tự viết (nếu có)
├── core/                      # hạ tầng của app, không chứa nghiệp vụ
│   ├── database/              # data-source.ts (entity, migration), migration, cli.ts (migrate, seed)
│   ├── health/                # health.controller.ts
│   └── clients/               # client TCP gọi service khác, khi ≥ 2 feature cùng dùng (nếu có)
└── features/
    └── <feature>/             # một vùng nghiệp vụ, xem mục 2
```

Không có thư mục nào khác ở cấp `src/`. Thư mục nào chưa có file thì chưa tạo.

**Khác MMA:** MMA có `src/shared/` và `src/workers/`. Ở đây không có:

| MMA                                                             | BE-Jujitsu                                                               | Vì sao                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `shared/guards`, `decorators`, `interceptors`, `filters`, `dto` | `libs/guards`, `libs/decorators`, `libs/interceptors`…                   | Nhiều service cùng dùng; chép vào từng app thì 5 bản lệch nhau (AGENTS.md luật 2) |
| `shared/constants`, `shared/utils`                              | Dùng ở nhiều app: `libs/constants`, `libs/utils`; một app: `src/common/` | Như trên                                                                          |
| `config/*.config.ts`                                            | `src/config/env.validation.ts` + hàm dựng ở `libs/configuration`         | Mỗi app chỉ nhận biến môi trường của mình                                         |
| `core/database`, `core/cache`                                   | `src/core/database`; module Redis ở `libs/configuration/redis.module.ts` |                                                                                   |
| `workers/`                                                      | Handler đặt trong feature sở hữu nó (mục 3)                              | Mỗi handler thuộc một nghiệp vụ                                                   |

## 2. Chia feature

1. **Feature = một vùng nghiệp vụ** (đăng nhập, người dùng, giải đấu, vé, đơn hàng…), không phải một class hay một bảng.
2. **Tài nguyên liên quan để phẳng trong cùng thư mục, đúng một module.** Ví dụ MMA `products/` chứa
   `products.*`, `categories.*`, `product-lines.*`, `product-images.*` (mỗi loại có controller, service riêng)
   và một `products.module.ts`. Không tạo module con lồng trong feature.
3. **Linh kiện chỉ một feature dùng nằm trong feature đó** (ví dụ `login-attempts.service.ts` chỉ `auth` dùng → nằm
   trong `auth/`). Dùng ở ≥ 2 nơi thì là feature riêng, gom các phần cùng một vòng đời vào đó (ví dụ `session/` của
   identity: phiên, access token, refresh token, JWKS; `auth` và guard toàn app cùng dùng).
4. **Mỗi entity một file, nằm ở feature sở hữu bảng.** Feature khác cần bảng đó thì import module của feature chủ; quan
   hệ TypeORM được import class entity của feature khác.
5. **Không có lớp repository riêng:** service inject thẳng `Repository<Entity>` của TypeORM (`@InjectRepository`), không
   viết `*.repository.ts`. Module đăng ký entity bằng `TypeOrmModule.forFeature([...])` và `exports: [TypeOrmModule]` để
   feature khác inject `Repository<Entity>`.
6. **DTO mỗi class một file** trong `dto/`. Kiểu dùng ở ≥ 2 file để trong `types/`; kiểu chỉ một file dùng thì để trong
   file đó. Tài liệu Swagger viết bằng `/** mô tả */` trên field (plugin không đọc `//`). DTO body thêm
   `@example "<giá trị>"`, **luôn trong ngoặc kép**: thiếu ngoặc thì mẫu có dấu cách bị bỏ im lặng, mẫu toàn chữ số
   thành kiểu number. DTO query không đặt `@example`, để ô tham số trống; mô tả hiện ngay trên ô.
7. **Controller:** route ở đầu file, hàm phụ HTTP (ghi cookie, đổi lỗi sang 429…) ở cuối file. Route cho fan và cho admin
   của cùng tài nguyên là 2 class, chung một file, class fan trước.
8. **Gọi feature khác trong cùng app:** import module mà feature kia `exports`, inject class của nó. Không vòng
   (A → B → A). Không import file của app khác (AGENTS.md luật 2).
9. Không tách feature chỉ để có thư mục: feature mới phải có bảng/khóa riêng hoặc API riêng.
10. **Không chia nhỏ file hàm thuần** (người dùng chốt 08/12/2026). Code của feature viết trong module, controller,
    service: hàm thuần chỉ service dùng thì `export function` ở cuối file service (spec gọi thẳng hàm đó trong
    `<resource>.service.spec.ts`); hàm đổi response thì ở cuối controller (luật 7). Cần tách thật (≥ 2 feature cùng dùng,
    service quá dài) thì gom vào **đúng một** file `<feature>.utils.ts` của feature, không tạo mỗi hàm một file
    (`registration-person.ts`, `planned-time.ts`…). File đã có trước quy tắc này (`category-order.ts`) giữ nguyên.

## 3. Một feature gồm gì

```text
features/<feature>/
├── <feature>.module.ts              # đúng một module
├── <resource>.controller.ts         # HTTP (fan + admin, mục 2 luật 7)
├── <resource>.tcp.controller.ts     # @MessagePattern cho lời gọi TCP từ service khác (S1, S2)
├── <resource>.consumer.ts           # nhận message RabbitMQ (E1, E2)
├── <resource>.gateway.ts            # Socket.IO
├── <resource>.cron.ts               # việc chạy theo lịch
├── <resource>.service.ts            # nghiệp vụ
├── <flow>.saga.ts                   # luồng nhiều bước có bước bù trừ (mua vé, mở trận)
├── <target>.client.ts               # gọi service khác qua TCP, khi chỉ feature này dùng
├── <name>.script.ts                 # Lua script Redis, cạnh service dùng nó
├── dto/<action>-<resource>.dto.ts
├── entities/<resource>.entity.ts    # PostgreSQL (TypeORM)
├── schemas/<resource>.schema.ts     # MongoDB (Mongoose)
├── types/<feature>.types.ts         # kiểu, lỗi dùng ở ≥ 2 file
├── <feature>.utils.ts               # hàm thuần, chỉ khi cần tách khỏi service (mục 2 luật 10), tối đa một file
├── *.spec.ts                        # cạnh file nó kiểm
└── context.md
```

Chỉ tạo file cần dùng. `<resource>` là tên tài nguyên số nhiều theo bảng (`matches`, `tickets`), `<feature>` là tên
thư mục.

## 4. Đặt tên

| Loại              | File                            | Class                                         |
| ----------------- | ------------------------------- | --------------------------------------------- |
| Module            | `tickets.module.ts`             | `TicketsModule`                               |
| Controller HTTP   | `tickets.controller.ts`         | `TicketsController`, `AdminTicketsController` |
| Controller TCP    | `match-days.tcp.controller.ts`  | `MatchDaysTcpController`                      |
| Consumer RabbitMQ | `match-results.consumer.ts`     | `MatchResultsConsumer`                        |
| Service           | `tickets.service.ts`            | `TicketsService`                              |
| Entity            | `entities/ticket.entity.ts`     | `Ticket`                                      |
| Schema Mongo      | `schemas/match-score.schema.ts` | `MatchScore`                                  |
| DTO               | `dto/create-ticket.dto.ts`      | `CreateTicketDto`                             |
| Kiểu              | `types/tickets.types.ts`        | `ITicketHold` (interface có tiền tố `I`)      |

Thư mục, file: kebab-case. Tên hàm, biến, hằng theo mục "Đặt tên" của `AGENTS.md`.

## 5. Code đặt ở đâu (tra nhanh)

| Code                                                            | Chỗ                                                                  |
| --------------------------------------------------------------- | -------------------------------------------------------------------- |
| Hằng số chỉ app này dùng                                        | `src/common/constants.ts`                                            |
| Tên lệnh, tên queue, khuôn dữ liệu giữa hai service             | `libs/messaging/src/lib/<bên-gọi>-<bên-nhận>.contract.ts`            |
| Hằng số nhiều service dùng (không phải tên message)             | `libs/constants`                                                     |
| Guard, decorator quyền (`@Public`, `@UserRoute`, `@AdminRoute`) | `libs/guards`                                                        |
| Decorator validation tự viết của app                            | `src/common/validators.ts`                                           |
| Biến môi trường                                                 | `src/config/env.validation.ts`                                       |
| Migration, seed                                                 | `src/core/database/`                                                 |
| Health check                                                    | `src/core/health/`                                                   |
| Client TCP tới service khác                                     | Một feature dùng: trong feature; ≥ 2 feature: `src/core/clients/`    |
| Bảng outbox, worker gửi outbox                                  | Feature phát sự kiện                                                 |
| Lua script Redis                                                | Cạnh service dùng nó, `<name>.script.ts`                             |
| Spec                                                            | Cạnh file nó kiểm                                                    |
| Hàm thuần của feature                                           | Cuối file service; cần tách thì `<feature>.utils.ts` (mục 2 luật 10) |

## 6. `context.md` mỗi feature

Bắt buộc. Tối đa 30 dòng, viết từ code thật. Đổi route, bảng, khóa Redis, message của feature thì sửa `context.md`
trong cùng commit.

```markdown
# <Tên feature>

<1–3 câu: feature làm gì, cho ai.>

## Dữ liệu sở hữu

- Bảng / collection: `...`
- Khóa Redis: `...` (TTL ...)

## API

| Method | Path | Ai gọi |
| ------ | ---- | ------ |

## Message (nếu có)

- Nhận: `...` (TCP/RabbitMQ, từ service nào)
- Gửi: `...`

## Phụ thuộc

- Feature trong app: `...`
- Service khác: `...`
- Lib: `@org/...`

## Luật nghiệp vụ chính

- ...
```

## 7. Ví dụ: identity

```text
features/
├── auth/          register, login, refresh, logout (/auth, /admin/auth); /me, /admin/me; chặn dò mật khẩu
├── session/       phiên Redis, ký access token, xoay refresh token, /.well-known/jwks.json; TokenService là AccessTokenVerifier cho guard toàn app
├── users/         bảng users; API admin quản lý fan (/admin/users); UsersService.createUser dùng chung cho đăng ký
├── admins/        bảng admins (entity, module export `TypeOrmModule` cho `auth`)
├── roles/         bảng roles, role_permissions (thêm controller, service khi có CRUD role)
└── permissions/   bảng permissions, đồng bộ danh mục quyền từ route admin lúc khởi động
```

`login-attempts.service.ts`, `me.controller.ts` nằm phẳng trong `auth/` vì chỉ `auth` dùng (luật 3). `session.service.ts`,
`refresh-token.ts`, `token.service.ts`, `jwks.controller.ts` gom vào `session/` vì cùng vòng đời phiên và guard toàn app
cũng dùng.

## 8. Gợi ý chia feature cho service chưa viết

Lấy từ bảng trách nhiệm trong `README.md`. **Là gợi ý, chốt khi viết**; chốt xong thì sửa bảng này cho khớp.

| Service       | Feature gợi ý                                                                                                                                                                                                                                                                                                                                   | Ghi chú                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `gateway`     | `core/health/`, `features/proxy/`                                                                                                                                                                                                                                                                                                               | Không có nghiệp vụ, không DTO                                            |
| `competition` | Đã có `clubs/`, `athletes/`, `disciplines/`, `events/`, `categories/`, `registrations/`, `brackets/`, `matches/`, `schedules/` (sàn, bảng nháp, chốt lịch), `referees/`, `event-referees/`, `videos/` (MongoDB), `announcements/` (MongoDB, gửi đẩy FCM). Gợi ý tiếp: cân trong `registrations/`, S2 trong `schedules/`, nhận E1 vào `matches/` | `schedules/` phát E2 qua outbox                                          |
| `commerce`    | Đã có `products/`, `cart/`, `orders/`, `payments/` (cửa hàng, IPN W1). Gợi ý tiếp: `tickets/` (vé, giữ chỗ), hoàn tiền tự động                                                                                                                                                                                                                  | `orders/` nhận E2; gọi S2 qua `competition.client.ts`                    |
| `scoring`     | `matches/` (mở trận S1, ghi điểm, phát E1), `live/` (Socket.IO), `venue-sync/` (kênh V)                                                                                                                                                                                                                                                         | Một codebase, ba vai trò: `app/app.module.ts` chọn feature theo cấu hình |

## 9. Trạng thái các app

| App           | Trạng thái                                                                                                                                                                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity`    | Theo cây này                                                                                                                                                                                                                                                    |
| `gateway`     | Theo cây này: `core/health/`, `features/proxy/`                                                                                                                                                                                                                 |
| `competition` | Theo cây này: `core/health/`, `core/admin-routes/`, `core/database/` (migrate), 12 feature: `clubs/`, `athletes/`, `disciplines/`, `events/`, `categories/`, `registrations/`, `brackets/`, `matches/`, `schedules/`, `referees/`, `event-referees/`, `videos/` |
| `commerce`    | Theo cây này: `core/health/`, `core/admin-routes/`, `core/database/` (migrate), 4 feature: `products/`, `cart/`, `orders/`, `payments/` (job hết hạn)                                                                                                           |
| `scoring`     | Còn khung Nx (`app/app.controller.ts`, `app.service.ts`); feature đầu tiên viết thẳng vào `features/`, xóa 2 file mẫu                                                                                                                                           |

## 10. Checklist thêm feature

- [ ] Đúng luật mục 2: vùng nghiệp vụ mới, hay thuộc feature đã có?
- [ ] Một `<feature>.module.ts`, import vào `app/app.module.ts`.
- [ ] Entity/schema ở `entities/`/`schemas/` của feature; DTO mỗi class một file; không tạo `*.repository.ts`
      (service inject `Repository<Entity>`, module `exports: [TypeOrmModule]` nếu feature khác cần).
- [ ] Hằng số ở `common/constants.ts` hoặc `libs/constants`; tên lệnh, queue, khuôn dữ liệu giữa service ở
      `libs/messaging/src/lib/<bên-gọi>-<bên-nhận>.contract.ts`.
- [ ] `context.md` theo mẫu mục 6.
- [ ] Chạy checklist [truoc-commit.md](truoc-commit.md).
