# Clubs

Danh mục CLB (đơn vị) của VĐV; CLB không có tài khoản, BTC nhập. Mỗi VĐV thuộc một CLB.

## Dữ liệu sở hữu

- Bảng: `clubs` (xóa mềm). Unique `lower(short_name)` giữa CLB chưa xóa, bỏ qua chuỗi rỗng (index nằm trong migration).

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                                                           | Quyền          |
| ------ | -------------------------------------------------------------- | -------------- |
| GET    | `/admin/clubs` (mảng, không phân trang, kèm `active_athletes`) | `CLUBS_LIST`   |
| POST   | `/admin/clubs`                                                 | `CLUBS_CREATE` |
| PATCH  | `/admin/clubs/:id`                                             | `CLUBS_UPDATE` |
| DELETE | `/admin/clubs/:id` (204)                                       | `CLUBS_DELETE` |

## Phụ thuộc

- Được dùng bởi `athletes` (`ClubsModule` export `TypeOrmModule`; quan hệ `Club.athletes`). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- Chỉ `name` bắt buộc; trường chữ khác không gửi thì lưu chuỗi rỗng (`email` rỗng hoặc đúng định dạng).
- Tên viết tắt trùng CLB chưa xóa (không phân biệt hoa thường) → 409 `CLUB_SHORT_NAME_EXISTS`; xóa CLB rồi dùng lại được.
- Xóa CLB còn VĐV chưa xóa → 409 `CLUB_IN_USE` (service tự đếm: khóa ngoại không chặn được xóa mềm).
- `active_athletes` = số VĐV `is_active` chưa xóa, đếm qua quan hệ bằng một câu SQL; `color` DB tự đặt, chưa có ô nhập.
