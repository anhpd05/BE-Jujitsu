# Banners

Banner trên trang chủ app và web: ảnh (Cloudinary, thư mục `vimma/banners`) kèm link mở khi bấm.

## Dữ liệu sở hữu

- Collection Mongo `banners` (competition_content_db, xóa mềm bằng `deletedAt`). Không có bảng Postgres nên không cần migration.

## API (prefix `/api/competition`)

| Method | Path                                                 | Quyền            |
| ------ | ---------------------------------------------------- | ---------------- |
| GET    | `/admin/banners` (mảng, theo `display_order`)        | `BANNERS_LIST`   |
| POST   | `/admin/banners`                                     | `BANNERS_CREATE` |
| PATCH  | `/admin/banners/:id` (id là ObjectId; có `position`) | `BANNERS_UPDATE` |
| DELETE | `/admin/banners/:id` (204)                           | `BANNERS_DELETE` |
| GET    | `/public/banners` (banner đang hiện)                 | public           |

## Phụ thuộc

- Không phụ thuộc module khác. Ảnh do CMS tải thẳng lên Cloudinary qua `POST /admin/uploads/signature` với `kind=banner`.

## Luật nghiệp vụ chính

- `title` 1–255 ký tự, `image_url` bắt buộc và phải là link `https://`.
- `link_url` không bắt buộc. Nếu có, phải là link `https://…` hoặc đường dẫn trong app/web: `/giai/:id`, `/vdv/:id`, `/cua-hang`, `/video`. App đổi đường dẫn sang màn tương ứng.
- `starts_at`, `ends_at` không bắt buộc. Nếu có cả hai thì `ends_at` phải sau `starts_at`, không thì 400 `BANNER_INVALID_PERIOD`. Khi PATCH, BE kiểm theo giá trị sau khi sửa.
- Thứ tự luôn liền `0..n-1`. `position` (tính từ 1) chèn banner vào vị trí đó; không gửi khi thêm thì xếp cuối; xóa thì đánh lại thứ tự.
- `/public/banners` chỉ trả banner `is_active`, đã tới `starts_at` (hoặc không đặt) và chưa tới `ends_at` (hoặc không đặt). BE không cache, nên tắt trên CMS là mất ngay.
