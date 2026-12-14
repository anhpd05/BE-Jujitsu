# Uploads

Cấp chữ ký để CMS tải ảnh thẳng lên Cloudinary. BE không nhận file; chỉ giữ `CLOUDINARY_API_SECRET` và ký.

## Dữ liệu sở hữu

- Không có bảng, collection hay khóa Redis. Ảnh nằm ở Cloudinary; các feature khác (giải, thông báo, VĐV, đăng ký, sản phẩm) chỉ lưu URL `https://res.cloudinary.com/...` mà FE gửi lên.

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                       | Quyền       |
| ------ | -------------------------- | ----------- |
| POST   | `/admin/uploads/signature` | `ANY_ADMIN` |

Body `{ "kind": "event_poster" | "announcement" | "athlete_avatar" | "athlete_cccd" | "product" | "pro_event_poster" | "pro_fighter_photo" }`. Trả `upload_url`, `api_key`, `timestamp`, `folder`, `allowed_formats`, `signature`, `max_bytes`; FE gửi multipart (file + 5 trường đầu) tới `upload_url`, Cloudinary trả `secure_url`.

## Luật nghiệp vụ chính

- Ký các tham số `allowed_formats`, `folder`, `timestamp` (SHA-1, theo tài liệu signed upload của Cloudinary): FE không đổi được thư mục hay đuôi file. Chữ ký hết hạn sau ~1 giờ phía Cloudinary.
- Thiếu một trong `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` → 503 `UPLOAD_NOT_CONFIGURED` (service vẫn khởi động bình thường).
- Ảnh CCCD (`athlete_cccd`) hiện cũng để dạng công khai, chỉ khó đoán URL; chưa dùng `type=authenticated`.
