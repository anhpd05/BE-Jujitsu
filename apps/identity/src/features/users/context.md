# Users

Tài khoản fan (người dùng app). Hiện chỉ có lớp đọc ghi DB cho `auth`; chưa có API CRUD riêng.

## Dữ liệu sở hữu

- Bảng: `users` (tạo bằng migration `core/database/1763700000000-init-identity.ts`)

## API

Chưa có. Route liên quan fan nằm ở `auth` (`/auth/*`, `/me`).

## Phụ thuộc

- Feature trong app: không
- Được dùng bởi: `auth` (`UsersRepository`)

## Luật nghiệp vụ chính

- `UsersRepository`: tìm theo email kèm `passwordHash`, tìm theo id, tạo fan, sửa `full_name`/`phone`.
- `password_hash` là cột `select: false`: chỉ `findByEmailWithPassword` lấy ra.
- Email so bằng `lower(email)` để dùng index `uq_users_email_ci`; trùng email do unique index chặn, trả 409 `EMAIL_EXISTS`.
- `status`: `ACTIVE` hoặc `LOCKED` (`AccountStatus`).
