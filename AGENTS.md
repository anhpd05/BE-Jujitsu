# BE-Jujitsu — quy tắc cho agent

## Bối cảnh nhóm

Nhóm 3 người: Quân, Tú, anhpd. Code chung repo này (BE) và `BaseWeb-Jujitsu/` (FE).

## Tech stack

| Phần           | Công nghệ                                                                         |
| -------------- | --------------------------------------------------------------------------------- |
| Monorepo       | Nx 24, npm workspaces, TypeScript 6                                               |
| Backend        | NestJS 11; 5 service: `gateway`, `identity`, `commerce`, `competition`, `scoring` |
| SQL            | PostgreSQL + TypeORM (identity, competition, commerce)                            |
| NoSQL          | MongoDB + Mongoose (scoring, nội dung của competition/commerce)                   |
| Cache, message | Redis, RabbitMQ                                                                   |
| Test, lint     | Jest, ESLint, Prettier                                                            |
| Frontend       | Next.js 16, React 19, Tailwind 4, TanStack Query                                  |

## Database dùng chung trên VPS

- Cả nhóm kết nối thẳng tới DB trên VPS qua Tailscale; máy dev không chạy Docker cho DB. Chuỗi kết nối để trong `.env`
  (không commit), xem [rules/ha-tang-docker.md](rules/ha-tang-docker.md).
- Entity là chuẩn của schema: đổi bảng thì sửa entity → `npx nx run identity:migration-generate --name=TenThayDoi` →
  `npx nx test identity --skip-nx-cache` → báo nhóm rồi `npx nx run identity:migrate`. Không sửa tay trên DB chung,
  không viết SQL migration tay. Các bước đầy đủ: [rules/doi-schema-db.md](rules/doi-schema-db.md).
- Giữ `synchronize: false`: bật lên thì app của người đang chạy entity cũ có thể xóa cột trên DB chung.
- DB chung chứa dữ liệu của cả nhóm: không DROP, TRUNCATE hay xóa hàng loạt khi chưa hỏi.
- VPS là môi trường chung để làm BTL, không có người dùng thật: smoke test, test tay, thử FE chạy thẳng vào DB và Redis
  trên VPS, dữ liệu test để lại cho cả nhóm xem (không dọn sau khi chạy). Tài khoản test `user@gmail.com`,
  `user1@gmail.com`, `user2@gmail.com`… mật khẩu `12345678`. Chi tiết: [rules/ha-tang-docker.md](rules/ha-tang-docker.md)
  mục "Dữ liệu test trên VPS".
- Stack DB trên VPS (`/opt/vijj`, compose `docker-compose.infra.yml`): PostgreSQL, MongoDB, RabbitMQ, 4 Redis
  (`redis-scoring`, `redis-commerce`, `redis-competition`, `redis-identity`). `redis-identity` có mật khẩu riêng của VPS
  (`REDIS_IDENTITY_PASSWORD` trong `/opt/vijj/.env`), cổng `<IP Tailscale>:16382`. Không test ở Redis local: chạy
  identity, smoke, test đều dùng Redis này (test ở database 14/15, app ở database 0).
- Ngoại lệ duy nhất: `apps/scoring-venue` (laptop đặt ở sân) dùng Redis local bằng Docker
  (`docker-compose.venue.yml`, AOF, `127.0.0.1:6390`) vì phải chấm tiếp khi mất Internet; venue không deploy lên VPS.
  Dựng và vận hành: [Docs/api-scoring-venue.md](Docs/api-scoring-venue.md).

## Deploy tự động (CI/CD)

**Push lên `main` = deploy lên VPS thật.** `https://api.aixstar.bond` (mobile, FE gọi) chạy bản mới nhất của `main`.

- Luồng: job `main` (lint, test, build) xanh → job `images` build 5 image lên GHCR → job `deploy` gọi Coolify → Coolify
  kéo image về chạy. CI đỏ thì không deploy, VPS giữ bản cũ. Chi tiết, khóa, rollback, lỗi hay gặp:
  [rules/ha-tang-docker.md](rules/ha-tang-docker.md) mục "Deploy BE lên VPS bằng Coolify".
- File: `Dockerfile` (một file cho 5 service, `--build-arg APP=`), `docker-compose.apps.yml` (Coolify đọc từ git),
  `.github/workflows/ci.yml` (job `images`, `deploy`).
- Thêm hoặc đổi biến môi trường của service: thêm `${TÊN:?}` vào `docker-compose.apps.yml` **và** điền giá trị trong
  Coolify **trước khi** push. Không ghi giá trị thật vào git.
- Service mới hoặc service đọc thêm DB: thêm vào `docker-compose.apps.yml` (`init: true`, `networks: [default, vijj-nw]`,
  gọi DB bằng tên service). Thêm app vào `apps/` thì thêm tên vào `matrix.app` của job `images`.
- Không build image trên VPS, không bật Auto deploy của Coolify, không mở cổng app ra ngoài VPS.
- Xem log từng service: `https://coolify.aixstar.bond` → `vijj` → `production` → `be-jujitsu`.

## Quy tắc riêng của repo

Trước khi làm việc thuộc danh mục dưới đây, đọc file `rules/` tương ứng. Quy tắc ở `rules/` ưu tiên hơn mặc định của Nx.

| Danh mục          | Đọc khi                                                                | File                                                   |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------ |
| Kiến trúc code    | Viết entity, service, controller; hợp đồng app ↔ lib                   | [rules/kien-truc-code.md](rules/kien-truc-code.md)     |
| Cấu trúc app      | Tạo feature, thêm file vào app, tạo app mới                            | [rules/cau-truc-app.md](rules/cau-truc-app.md)         |
| Tạo app           | `nx g @nx/nest:application`, thêm service                              | [rules/tao-app.md](rules/tao-app.md)                   |
| Tạo lib           | `nx g @nx/js:library` / `@nx/nest:library`; sửa `package.json` của lib | [rules/tao-lib.md](rules/tao-lib.md)                   |
| Import, phụ thuộc | Import `@org/*`; thêm/bỏ dependency; cài npm                           | [rules/import-phu-thuoc.md](rules/import-phu-thuoc.md) |
| Task              | Sửa `targets`, `targetDefaults`, `dependsOn`, `inputs`                 | [rules/task.md](rules/task.md)                         |
| Hạ tầng, deploy   | Sửa `.env`, chuỗi kết nối; deploy lên VPS                              | [rules/ha-tang-docker.md](rules/ha-tang-docker.md)     |
| Đổi schema DB     | Thêm/sửa bảng, cột, index; sinh và chạy migration                      | [rules/doi-schema-db.md](rules/doi-schema-db.md)       |
| Trước commit      | **Mọi** commit                                                         | [rules/truoc-commit.md](rules/truoc-commit.md)         |
| Sự cố             | Task, cache, import chạy sai                                           | [rules/xu-ly-su-co.md](rules/xu-ly-su-co.md)           |

Những luật hay bị vi phạm nhất:

1. Import theo từng file `@org/<lib>/<file>`, không `@org/<lib>`; lib không có `src/index.ts`.
2. Service không import code của service khác; dùng chung qua `libs/`, gọi nhau lúc chạy qua TCP hoặc RabbitMQ.
3. `npx nx sync:check` và `npx nx run-many -t lint test build typecheck` phải pass trước khi commit.
4. Hạn chế tạo file `.spec.ts`: chỉ viết khi được yêu cầu hoặc logic dễ sai.
5. **Cấm code luộm thuộm.** Làm theo [rules/kien-truc-code.md](rules/kien-truc-code.md) (mẫu MMA đã sửa): tách
   controller → service dùng thẳng `Repository<Entity>` (không có lớp repository riêng); hợp đồng là `abstract class`, không `interface` + chuỗi/Symbol + `@Inject('...')`;
   không `any`, không ép kiểu để im lỗi; không hardcode (hằng ở `src/common/constants.ts`); tên theo mục "Đặt tên";
   đặt file theo [rules/cau-truc-app.md](rules/cau-truc-app.md).

## Comment và giải thích

Người đọc là sinh viên mới làm quen microservice.

- **Comment đầu hàm (hoặc đầu class, hằng): chỉ 1–2 dòng cô đọng** nói nó làm gì: nhận gì, trả gì, khi nào báo lỗi
  (ví dụ `// Ghi danh sách quyền vào bảng: quyền mới thì thêm, quyền đã có thì cập nhật`). Không chép lại tên hàm,
  không dồn luật, lý do, ví dụ lên đầu hàm: đọc đầu hàm mà chưa thấy code thì không hiểu được.
- **Phần giải thích chính nằm trong thân hàm**, ngay trên (hoặc cuối) dòng code nó nói tới: dòng này viết vậy để làm gì,
  ý nghĩa ra sao, bỏ đi thì hỏng gì, kèm ví dụ khi cần. Mỗi comment tối đa 2–3 dòng.
  - Hàm nhiều bước: `// Bước 1: …`, `// Bước 2: …` ngay trên đoạn code của bước, nói bước làm gì và ra kết quả gì
    (trả gì, lỗi gì). Ví dụ `// Bước 2: chỉ nhận trận đã có trong lịch công bố. Chưa có → 409 MATCH_NOT_PUBLISHED.`
  - Tham số cấu hình (option của queue, pipe…): comment cuối từng dòng nói ý nghĩa, ví dụ
    `'x-delivery-limit': 3, // tin bị trả lại quá 3 lần thì RabbitMQ thôi giao, chuyển sang DLQ`.
  - Mẫu đầy đủ: `libs/messaging/src/lib/rabbitmq-tcp.transport.ts`.
- Không vẽ sơ đồ đánh số ①②③, không có đoạn "Tóm lại 3 điều".

## Đặt tên

Tên phải đọc là hiểu nó làm gì, gắn với logic nghiệp vụ. **Cấm đặt tên vớ vẩn**: viết tắt, mơ hồ, chung chung.

- Hàm: động từ + đối tượng, nói đúng việc làm. `findByEmailWithPassword`, `rotateRefreshToken`, `getFromCacheOrLoad`;
  không `peekOwner`, `signFor`, `cached`, `run`, `handle`, `process`, `doX`, `checkAndX`.
- Biến, tham số: danh từ đầy đủ. `refreshToken`, `sessionOwner`, `lockRemainingMs`; không `t`, `res2`, `tmp`, `data`,
  `peek`, `tail`, `ok` (trừ biến đếm vòng lặp `i` và tham số callback ngắn như `(p) => p.id`).
- Hằng: VIẾT_HOA, nói rõ đơn vị nếu là số (`REFRESH_TTL_MS`, `LOGIN_LOCK_SECONDS`). Tên metadata, khóa Redis là chữ có
  nghĩa (`'routeAccess'`, `identity:session:<sid>`), không ký hiệu khó đoán.
- Interface: tiền tố `I` + PascalCase (`IAuthUser`, `IAdminRoutePermission`, `ISessionOwner`), nhìn tên là biết interface.
  `type`, `class`, `abstract class` không thêm `I` (`AccessTokenVerifier`, `RouteAccess`).
- Thư mục, file: mỗi thư mục một việc, tên theo việc đó (`session/`, `login-attempts/`); không gom 2 việc khác nhau
  vào một thư mục.
- Tên do framework quy định (`onModuleInit`, `canActivate`) giữ nguyên; để thân hàm gọi sang một hàm tên rõ nghĩa.
- Test: helper đặt tên theo việc (`createGuard`, `buildTestToken`, `createAuthServiceWithMocks`), không `setup`, `forge`.
