# Users

Tài khoản fan: bảng `users`, API quản lý fan cho admin CMS và nghiệp vụ tạo fan dùng chung với đăng ký.

## Dữ liệu sở hữu

- Bảng `users`: `created_at`, `updated_at`, `deleted_at` từ `TimestampedEntity`. `avatar_url` do fan tự đổi qua `PATCH /me`; API admin chỉ trả về, không sửa.
- Khóa Redis: không sở hữu; xóa `identity:profile:user:<id>` (cache `/me` của `auth`) sau PATCH, DELETE, restore.

## API (prefix `/api`; qua gateway `/api/identity/...`)

| Method             | Path                       | Ai gọi                                                 |
| ------------------ | -------------------------- | ------------------------------------------------------ |
| GET, POST          | `/admin/users`             | `SUPER_ADMIN` hoặc admin được gán đúng `method + path` |
| GET, PATCH, DELETE | `/admin/users/:id`         | Như trên                                               |
| POST               | `/admin/users/:id/restore` | Như trên                                               |

## Phụ thuộc

- Feature trong app: không
- Được dùng bởi: `auth` (`UsersService.createUser` khi đăng ký; `Repository<User>` để đăng nhập, đọc/sửa `/me`)
- Lib: `@org/guards` (`@AdminRoute`), `@org/contracts` (danh mục quyền), `@org/configuration` (`TimestampedEntity`, Redis)

## Luật nghiệp vụ chính

- Xóa mềm hoặc khóa: login, refresh từ chối; `GET /me`, `PATCH /me` trả 404. Access token còn hạn (≤ 15 phút) vẫn qua guard ở API khác.
- Admin xóa thì giữ nguyên thông tin và khôi phục được. Fan tự xóa (`DELETE /me` của `auth`) thì thông tin cá nhân đã bị thay: restore chỉ hiện lại dòng "Tài khoản đã xóa", không đăng nhập được.
- Khóa/xóa không hủy phiên Redis (quyết định D6): khôi phục hoặc mở khóa trong 7 ngày thì refresh token chưa dùng tới lại dùng được. Đã chấp nhận.
- Email so bằng `lower(email)`; fan bị admin xóa vẫn giữ email (`uq_users_email_ci`): tạo trùng → 409 `EMAIL_EXISTS`.
- PATCH, DELETE chỉ tác động fan chưa xóa (không có/đã xóa → 404 `USER_NOT_FOUND`); restore fan chưa xóa trả luôn.
- `password_hash` là cột `select: false` (chỉ đăng nhập lấy), không bao giờ có trong response.
- Xóa cache hỏng sau khi đã ghi DB → 503 `PROFILE_CACHE_UNAVAILABLE`, dữ liệu DB đã đổi.
