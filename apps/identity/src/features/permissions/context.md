# Permissions

Danh mục quyền của CMS. Mỗi lần identity khởi động, kiểm route `@AdminRoute('<code>')` khớp danh mục rồi ghi cả danh
mục vào bảng, để CMS luôn thấy đủ quyền gán cho role mà không phải khai tay.

## Dữ liệu sở hữu

- Bảng: `permissions` (một quyền = method + mẫu route không có `/api`; unique theo `method`, `path` và theo `code`; có `app_service`)
- `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`; đồng bộ không xóa mềm quyền.

## API

`GET /admin/permissions` (admin có quyền `PERMISSIONS_LIST`): danh mục quyền `{ id, code, app_service, module, method, path, name, requires }`,
`requires` là id các quyền phải bật kèm; chỉ trả quyền có `code` nằm trong danh mục.

## Phụ thuộc

- Feature trong app: không
- Được dùng bởi: `roles` (quan hệ `Role.permissions`), `admins` (nạp quyền của admin)
- Lib: `@org/guards/admin-route-scanner` (`AdminRouteScanner`), `@org/contracts/permissions` (danh mục), `@nestjs/core` (`DiscoveryModule`)

## Luật nghiệp vụ chính

- Đồng bộ chạy ở `onApplicationBootstrap`; lỗi (DB, `@AdminRoute` khai sai) làm app dừng khởi động.
- `PermissionSyncService` gọi `Repository<Permission>.upsert` theo (`method`, `path`), dòng không đổi thì không ghi lại.
- Route bị xóa khỏi code thì KHÔNG xóa quyền (xóa là mất quyền đã gán qua `role_permissions`); cần thì dọn tay.
- Danh mục `@org/contracts/permissions` (`ALL_PERMISSIONS`) là nguồn duy nhất; identity ghi cả danh mục (mọi service) lúc khởi động, không chỉ route của identity.
- Cột `code` (duy nhất) là tên quyền FE và BE nhận ra; `app_service` chỉ để hiển thị, guard không đọc.
