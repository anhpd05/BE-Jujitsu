# Categories

Hạng mục (nội dung thi đấu) của một giải = loại hình × giới tính × hạng cân × lứa tuổi.

## Dữ liệu sở hữu

- Bảng: `categories` (xóa mềm; `event_id`, `discipline_id` RESTRICT). Unique `(event_id, name)` giữa hạng mục chưa xóa.
- Enum: `gender` M/F (null = hỗn hợp), `type` INDIVIDUAL/TEAM, `bracket_type` SINGLE_ELIMINATION/ROUND_ROBIN.

## API (prefix `/api/competition`)

| Method               | Path                                                                | Ai gọi                                      |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------------- |
| GET                  | `/public/events/:eventId/categories`                                | Công khai (giải đang hiện)                  |
| GET                  | `/admin/events/:eventId/categories` (mảng đã sắp, không phân trang) | `CATEGORIES_LIST`                           |
| POST                 | `/admin/events/:eventId/categories/bulk`                            | `CATEGORIES_CREATE`                         |
| GET / PATCH / DELETE | `/admin/categories/:id`                                             | `CATEGORIES_DETAIL` / `_UPDATE` / `_DELETE` |
| POST                 | `/admin/categories/:id/lock`, `/unlock`                             | `CATEGORIES_LOCK`, `CATEGORIES_UNLOCK`      |

## Phụ thuộc

- `events` (`Repository<Event>`), `disciplines` (`Repository<Discipline>`). Đếm hồ sơ qua quan hệ `category.registrations`,
  không import `RegistrationsModule` (tránh vòng). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- Sắp: thứ tự loại hình → nam/nữ/hỗn hợp → tuổi (không giới hạn cuối) → hạng cân **theo số** (`category-order.ts`). `age_group` U14/U16/U18/O18 theo bảng của FE.
- `weight_class` là chữ dạng `60`, `+94`, null = không chia cân; tuổi min ≤ max → 400 `AGE_RANGE_INVALID`.
- Tạo hàng loạt: dòng trùng tên (không phân biệt hoa thường, kể cả trong lô) vào `failed`, dòng khác vẫn tạo.
- Tên trùng khi sửa → 409 `CATEGORY_NAME_EXISTS`; đổi loại hình khi đã khóa → 409 `CATEGORY_LOCKED`; loại hình tắt → 400.
- Danh sách admin kèm `total`, `approved`, `pending`: hồ sơ cá nhân/trưởng đội chưa xóa, một câu `COUNT ... FILTER`.
- Còn hồ sơ đăng ký chưa xóa: xóa, hoặc đổi `type`/loại hình/giới tính/tuổi → 409 `CATEGORY_IN_USE`.
- Sửa, xóa, khóa/mở khóa chạy trong transaction, khóa dòng giải trước (cùng thứ tự khóa với đăng ký).
- Chưa làm (chờ sơ đồ): trạng thái sơ đồ, chặn mở khóa khi đã có trận, khóa đổi `bracket_type`.
