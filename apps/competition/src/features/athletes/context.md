# Athletes

Hồ sơ gốc VĐV, thuộc một CLB; VĐV không có tài khoản, BTC nhập. Mô hình lấy từ `tttc_athletes` của mma-be.

## Dữ liệu sở hữu

- Bảng: `athletes` (xóa mềm; `club_id` → `clubs` RESTRICT; `gender` `M`/`F`; index `club_id`)

## API (prefix `/api/competition`, chỉ admin vì có số CCCD)

| Method | Path                                                             | Quyền             |
| ------ | ---------------------------------------------------------------- | ----------------- |
| GET    | `/admin/athletes` (phân trang; `club_id`, `search`, `is_active`) | `ATHLETES_LIST`   |
| GET    | `/admin/athletes/:id`                                            | `ATHLETES_DETAIL` |
| POST   | `/admin/athletes` (`club_id` trong body)                         | `ATHLETES_CREATE` |
| PATCH  | `/admin/athletes/:id`                                            | `ATHLETES_UPDATE` |
| DELETE | `/admin/athletes/:id` (204)                                      | `ATHLETES_DELETE` |

## Phụ thuộc

- Feature `clubs` (inject `Repository<Club>` kiểm CLB khi thêm). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- Không đổi CLB sau khi tạo (PATCH có `club_id` → 400). `dob` null hoặc `YYYY-MM-DD` có thật, từ 1900 đến hôm nay.
- `cccd` ≤ 20 ký tự, không unique, không kiểm định dạng. Ảnh chỉ lưu chuỗi URL; chưa có endpoint upload.
- Cảnh báo trùng họ tên + năm sinh trong CLB do FE tự làm. `search` tìm trong họ tên hoặc CCCD (đã thoát `%`, `_`).
- Xóa VĐV còn hồ sơ đăng ký giải chưa xóa → 409 `ATHLETE_IN_USE` (khóa dòng VĐV rồi đếm qua `athlete.registrations`).
- Sửa hồ sơ gốc không đổi hồ sơ đã duyệt: giải dùng bản chụp chụp lúc duyệt (feature `registrations`).
