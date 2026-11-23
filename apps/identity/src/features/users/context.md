# Users

Tài khoản fan: bảng `users`, API quản lý fan cho admin CMS và nghiệp vụ tạo fan dùng chung với đăng ký.

## Dữ liệu sở hữu

- Bảng `users`: `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`.
- Sau PATCH, DELETE hoặc restore: xóa khóa Redis `identity:profile:user:<id>` (cache `/me` của `auth`).

## API (prefix `/api`; qua gateway `/api/identity/...`)

| Method             | Path                       |
| ------------------ | -------------------------- |
| GET, POST          | `/admin/users`             |
| GET, PATCH, DELETE | `/admin/users/:id`         |
| POST               | `/admin/users/:id/restore` |

`SUPER_ADMIN` hoặc admin được gán quyền đúng `method + path`. Sáu quyền nằm trong nhóm `module = 'users'`.

## Phụ thuộc

- `auth` dùng `UsersService.createUser` khi đăng ký và `Repository<User>` để đăng nhập, đọc/sửa `/me`.
- Lib: `@org/guards` (`@AdminRoute`), `@org/configuration` (`TimestampedEntity`, Redis).

## Luật nghiệp vụ chính

- Xóa mềm: login/refresh từ chối tài khoản đã xóa; access token còn hạn vẫn qua guard. PATCH `/me` không sửa dòng đã xóa.
- Email fan đã xóa vẫn bị giữ bởi `uq_users_email_ci`: tạo trùng → 409 `EMAIL_EXISTS`.
- PATCH, DELETE chỉ tác động fan chưa xóa; restore fan chưa xóa trả tài khoản hiện tại. Không trả `password_hash`.
