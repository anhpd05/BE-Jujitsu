# Roles

Vai trò của admin và danh sách quyền gán cho từng vai trò. SUPER_ADMIN tạo, đổi tên, xóa role tùy biến và gán quyền.

## Dữ liệu sở hữu

- Bảng: `roles` (có `is_system`), `role_permissions` (bảng nối role ↔ permission, `ON DELETE CASCADE`, không có 3 cột của `TimestampedEntity`)

## API (prefix `/api`; qua gateway `/api/identity/...`)

| Method | Path                           | Ai gọi                           |
| ------ | ------------------------------ | -------------------------------- |
| GET    | `/admin/roles`                 | Admin có quyền `ROLES_LIST`      |
| POST   | `/admin/roles`                 | SUPER_ADMIN                      |
| PATCH  | `/admin/roles/:id`             | SUPER_ADMIN (đổi tên)            |
| DELETE | `/admin/roles/:id`             | SUPER_ADMIN (xóa mềm)            |
| PUT    | `/admin/roles/:id/permissions` | SUPER_ADMIN (thay toàn bộ quyền) |

## Phụ thuộc

- Feature trong app: `permissions` (entity `Permission`), `admins` (`Repository<Admin>`); được dùng bởi `admins`, `cli.ts` (seed)
- Lib: `@org/guards/auth.model` (`SUPER_ADMIN`), `@org/contracts/permissions` (danh mục, quyền phụ thuộc)

## Luật nghiệp vụ chính

- Role hệ thống (`is_system`: `SUPER_ADMIN`, `ADMIN`, `STAFF`) không đổi tên, không xóa; `SUPER_ADMIN` không sửa quyền, qua mọi kiểm quyền.
- Mã role tự do 1–32 ký tự; mã role đã xóa mềm vẫn bị giữ (tạo lại: 409 `ROLE_CODE_EXISTS`).
- Xóa mềm chỉ khi không còn admin giữ role (409 `ROLE_IN_USE`); xóa khóa dòng role `pessimistic_write`, `admins` khóa `pessimistic_read` khi gán; không deadlock vì mỗi transaction chỉ khóa 1 dòng role.
- Gán quyền: id thuộc danh mục, đủ quyền phụ thuộc (400 `PERMISSION_DEPENDENCY_MISSING` kèm `missing`); xong xóa cache `/admin/me` của admin giữ role.
