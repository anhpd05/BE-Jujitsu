# Roles

Vai trò của admin và danh sách quyền gán cho từng vai trò. Hiện chỉ có entity; thêm controller, service khi có CRUD role.

## Dữ liệu sở hữu

- Bảng: `roles`, `role_permissions` (bảng nối role ↔ permission, `ON DELETE CASCADE`)
- `roles` kế thừa 3 cột của `TimestampedEntity`; bảng nối `role_permissions` không có 3 cột này.

## API

Chưa có.

## Phụ thuộc

- Feature trong app: `permissions` (entity `Permission`)
- Được dùng bởi: `admins` (quan hệ `Admin.role`), `core/database/cli.ts` (seed role)
- Lib: `@org/guards/auth.model` (`RoleCode`, `SUPER_ADMIN`)

## Luật nghiệp vụ chính

- Mã role (`code`) thuộc `RoleCode`: `SUPER_ADMIN`, `ADMIN`, `STAFF` (seed trong `cli.ts`).
- `SUPER_ADMIN` qua mọi kiểm quyền; `/admin/me` trả `permissions: []` cho role này.
- Chưa có API xóa role. Không xóa mềm role đang được gán: join `Admin.role` sẽ lọc mất role đó.
