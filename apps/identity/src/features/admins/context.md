# Admins

Tài khoản quản trị CMS. Mỗi admin có một role; quyền của admin là quyền của role. Hiện chỉ có entity và module cho `auth` đọc DB.

## Dữ liệu sở hữu

- Bảng: `admins` (cột `role_id` trỏ `roles`)
- `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`; chưa có API xóa mềm admin.

## API

Chưa có. Route liên quan admin nằm ở `auth` (`/admin/auth/*`, `/admin/me`).

## Phụ thuộc

- Feature trong app: `roles` (entity `Role`), `permissions` (entity `Permission`) để nạp admin kèm role và quyền
- Được dùng bởi: `auth` (import `AdminsModule`, inject `Repository<Admin>`)

## Luật nghiệp vụ chính

- Admin luôn được lấy kèm role + quyền (`relations` ở `auth.service.ts`, `me.service.ts`), vì ký access token và trả `/admin/me` đều cần.
- `password_hash` là cột `select: false`: chỉ truy vấn đăng nhập ở `auth.service.ts` chọn (`select`) lấy ra.
- Email so bằng `lower(email)` để dùng index `uq_admins_email_ci`.
