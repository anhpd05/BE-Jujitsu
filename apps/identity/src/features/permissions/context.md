# Permissions

Danh mục quyền của CMS. Mỗi lần identity khởi động, quét route `@AdminRoute({ module, name })` rồi ghi vào bảng, để CMS
luôn thấy đủ quyền gán cho role mà không phải khai tay.

## Dữ liệu sở hữu

- Bảng: `permissions` (một quyền = method + mẫu route không có `/api`; unique theo `method`, `path`)
- `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`; đồng bộ không xóa mềm quyền.

## API

Chưa có.

## Phụ thuộc

- Feature trong app: không
- Được dùng bởi: `roles` (quan hệ `Role.permissions`), `admins` (nạp quyền của admin)
- Lib: `@org/guards/admin-route-scanner` (`AdminRouteScanner`), `@nestjs/core` (`DiscoveryModule`)

## Luật nghiệp vụ chính

- Đồng bộ chạy ở `onApplicationBootstrap`; lỗi (DB, `@AdminRoute` khai sai) làm app dừng khởi động.
- `PermissionSyncService` gọi `Repository<Permission>.upsert` theo (`method`, `path`), dòng không đổi thì không ghi lại.
- Route bị xóa khỏi code thì KHÔNG xóa quyền (xóa là mất quyền đã gán qua `role_permissions`); cần thì dọn tay.
