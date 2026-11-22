# Admins

Tài khoản quản trị CMS. Mỗi admin có một role; quyền của admin là quyền của role. Hiện chỉ có lớp đọc DB cho `auth`.

## Dữ liệu sở hữu

- Bảng: `admins` (cột `role_id` trỏ `roles`)

## API

Chưa có. Route liên quan admin nằm ở `auth` (`/admin/auth/*`, `/admin/me`).

## Phụ thuộc

- Feature trong app: `roles` (entity `Role`), `permissions` (entity `Permission`) để nạp admin kèm role và quyền
- Được dùng bởi: `auth` (`AdminsRepository`)

## Luật nghiệp vụ chính

- Admin luôn được lấy kèm role + quyền (`findByEmailWithPassword`, `findByIdWithPermissions`), vì ký access token và trả `/admin/me` đều cần.
- `password_hash` là cột `select: false`: chỉ `findByEmailWithPassword` lấy ra.
- Email so bằng `lower(email)` để dùng index `uq_admins_email_ci`.
