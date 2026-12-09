# Disciplines

Loại hình thi đấu (vd. Ne-Waza, Fighting, Duo System): danh mục chung của mọi giải, mỗi hạng mục chọn một loại hình.
FE gọi là "loại hình"; "nội dung" bên FE là hạng mục (`categories`).

## Dữ liệu sở hữu

- Bảng: `disciplines` (xóa mềm). Unique `code` giữa loại hình chưa xóa; mã và mã ngắn lưu chữ hoa.

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                                                                          | Quyền                |
| ------ | ----------------------------------------------------------------------------- | -------------------- |
| GET    | `/admin/disciplines` (mảng, theo `display_order`; `is_active`; kèm `used_by`) | `DISCIPLINES_LIST`   |
| POST   | `/admin/disciplines`                                                          | `DISCIPLINES_CREATE` |
| PATCH  | `/admin/disciplines/:id` (gồm bật/tắt `is_active`)                            | `DISCIPLINES_UPDATE` |
| DELETE | `/admin/disciplines/:id` (204)                                                | `DISCIPLINES_DELETE` |

## Phụ thuộc

- Được dùng bởi `categories` (`DisciplinesModule` export `TypeOrmModule`; quan hệ `Discipline.categories`). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- Chỉ `code`, `name` bắt buộc; `display_order` mặc định 0 (nhỏ đứng trước), `is_active` mặc định true.
- Cấu hình hiệp cho mọi trận của loại hình: `round_count` (1–5, mặc định 2) × `round_seconds` (30–900, mặc định 180
  giây). Scoring (đợt 4) dùng để chạy đồng hồ hiệp.
- Mã trùng loại hình chưa xóa → 409 `DISCIPLINE_CODE_EXISTS`; xóa rồi dùng lại mã được.
- Xóa khi còn hạng mục chưa xóa dùng → 409 `DISCIPLINE_IN_USE` (nên tắt `is_active` thay vì xóa).
- Loại hình đang tắt không chọn được khi tạo hạng mục mới; hạng mục cũ vẫn giữ.
