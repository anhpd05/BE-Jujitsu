# Admins

Tài khoản quản trị CMS. Mỗi admin có một role; quyền của admin là quyền của role. SUPER_ADMIN tạo tài khoản, gán role, khóa.

## Dữ liệu sở hữu

- Bảng: `admins` (cột `role_id` trỏ `roles`); `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`; không có API xóa admin, chỉ khóa.

## API (prefix `/api`; qua gateway `/api/identity/...`)

| Method | Path                | Ai gọi                       |
| ------ | ------------------- | ---------------------------- |
| GET    | `/admin/admins`     | Admin có quyền `ADMINS_LIST` |
| POST   | `/admin/admins`     | SUPER_ADMIN (mật khẩu tạm)   |
| PATCH  | `/admin/admins/:id` | SUPER_ADMIN (đổi role, khóa) |

Route đăng nhập, đăng xuất admin nằm ở `auth` (`/admin/auth/*`, `/admin/me`).

## Phụ thuộc

- Feature trong app: `roles` (entity `Role`), `permissions` (entity `Permission`) để nạp admin kèm role và quyền
- Được dùng bởi: `auth` (import `AdminsModule`, inject `Repository<Admin>`), `roles` (đếm admin giữ role)

## Luật nghiệp vụ chính

- Chỉ SUPER_ADMIN ghi; không sửa chính mình (`CANNOT_MODIFY_SELF`), không sửa admin SUPER_ADMIN (`SUPER_ADMIN_LOCKED`), không gán role SUPER_ADMIN (`SUPER_ADMIN_NOT_ASSIGNABLE`).
- Khóa admin không hủy phiên Redis: làm mới token kế tiếp tự bị từ chối vì `auth.service.ts` chỉ cho admin `ACTIVE`; đổi role, khóa xong xóa cache `/admin/me`.
- Gán role khóa chia sẻ dòng role (`pessimistic_read`) để `roles` không xóa role giữa chừng.
- Admin lấy kèm role + quyền (`relations` ở `auth.service.ts`, `me.service.ts`); `password_hash` là cột `select: false`, không bao giờ có trong response.
- Email so bằng `lower(email)` để dùng index `uq_admins_email_ci`.
