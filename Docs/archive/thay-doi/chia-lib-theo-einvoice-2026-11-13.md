# Chia lại `libs/` theo khung einvoice (13/11/2026)

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

**Giai đoạn tham khảo, chưa phải chuẩn.** Tài liệu trong `kien-truc/` do AI soạn từ báo cáo giữa kì; nhóm dùng để tra
cứu và ghi chú. Danh sách lib dưới đây chưa ghi vào `08` và sẽ chốt khi viết code.

## Lý do

`kien-truc/06` cũ chỉ có 4 lib (`contracts`, `auth`, `common`, `messaging`), không có `constants`. Nhóm muốn có lib hằng
số riêng như khung einvoice của thầy (`einvoice-backend/libs/`, 12 lib), nên đối chiếu 12 lib đó với kiến trúc ViJJ.

## Danh sách lib mới (tham khảo)

| Lib | Thay cho phần nào của bản cũ | Lib einvoice |
|---|---|---|
| `constants` | Tên message TCP, `roles.ts`, `permissions/catalog.ts` (cũ ở `contracts`); mã lỗi (cũ ở `common`) | `constants` |
| `contracts` | Chỉ còn kiểu dữ liệu: S1, S2, E1, E2, `JwtPayload`, body lỗi | `interfaces` |
| `configuration` | Mới: đọc biến môi trường, cấu hình TCP client, RabbitMQ, TypeORM, Mongo, Redis | `configuration` |
| `guards` | `JwtGuard`, `PermissionGuard` (cũ ở `auth`) | `guards` |
| `decorators` | `@Public()`, `@CurrentUser()` (cũ ở `auth`) | `decorators` |
| `interceptors` | Exception filter, body lỗi chuẩn (cũ ở `common`) | `interceptors` |
| `middlewares` | Mới: `correlationId`, log request | `middlewares` |
| `utils` | `withTimeout()`, phân trang (cũ ở `common`) | `utils` |
| `messaging` | Giữ nguyên | `kafka` (ViJJ dùng RabbitMQ) |

Không chép `entities`, `schemas` (dùng chung entity là Shared Database, trái R4) và `observability` (không thuộc phạm vi).

## File đã sửa

| File | Thay đổi |
|---|---|
| `kien-truc/06` | Ghi chú "giai đoạn tham khảo" đầu file và đầu mục `libs/`; cây thư mục và bảng `libs/` theo danh sách mới, thêm cột generator và lib einvoice tương ứng; bảng "không chép"; cách nối lib kiểu TS solution của Nx 24 so với path alias của einvoice; quy ước Response, Lỗi trỏ sang `libs/interceptors`, `libs/constants` |
| `kien-truc/05` | `PermissionGuard` ở `libs/guards`; danh mục quyền ở `libs/constants/src/lib/permissions/catalog.ts` |
| `kien-truc/03` | `withTimeout()` ở `libs/utils` |
| `kien-truc/02` | Bảng `permissions` nạp từ `libs/constants` |
| `README.md` | Ghi chú tài liệu `kien-truc/` là tham khảo; trạng thái repo (đã có `identity`, `gateway`, `contracts`); bước 3 của "Hướng làm" trỏ lib mới; dòng nhật ký này |

## Đã tạo trong `BE-Jujitsu/` (13/11/2026, chiều)

- Giữ scope `@org`.
- Tạo 8 lib mới bằng generator (lệnh ở mục `libs/` của `kien-truc/06`): `constants`, `utils` bằng `@nx/js:library`
  (`--bundler=tsc`); `configuration`, `guards`, `decorators`, `interceptors`, `middlewares`, `messaging` bằng
  `@nx/nest:library` (`--buildable`). Mỗi lib có `--name` ngắn.
- Kiểm tra: `npx nx show projects` ra 11 project; `npx nx run-many -t build` → `Successfully ran target build for 11 projects`.
- `kien-truc/06` ghi đã tạo, cách chọn generator, lệnh đã dùng; `README.md` cập nhật trạng thái.
- Quy ước import theo từng file (subpath exports): 9 lib đổi `exports` sang `"./*"` (`src/lib/*.ts` cho editor,
  `dist/lib/*.js` cho Node), bỏ `src/index.ts`, `main`, `module`, `types`. Thử với `identity` →
  `@org/configuration/tcp.config`: typecheck, build, `node dist/main.js`, `nx graph` đều đạt; đã gỡ code thử.
  Build lại sạch: `nx run-many -t build typecheck --skip-nx-cache` → thành công cho 11 project.

## Việc còn mở

- Viết code thật cho từng lib; app khai `"@org/<lib>": "*"` trong `dependencies` khi bắt đầu dùng (hiện `nx graph`
  chưa có cạnh nào giữa các project).
- Đặt `"nx": { "name": "contracts" }` cho `contracts` nếu muốn tên ngắn đồng bộ.
- Ghi danh sách lib vào `08` khi nhóm chốt.
