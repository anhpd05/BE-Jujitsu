# Referees

Hồ sơ gốc trọng tài của hệ thống (không gắn với giải nào); trọng tài không có tài khoản, BTC nhập. Mỗi hồ sơ có một đơn vị (CLB), có thể chưa có.

## Dữ liệu sở hữu

- Bảng: `referees` (xóa mềm), cột `club_id` → `clubs` (SET NULL). Giải chụp lại hồ sơ này sang `event_referees` (feature `event-referees`).

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                                       | Quyền             |
| ------ | ------------------------------------------ | ----------------- |
| GET    | `/admin/referees` (mảng, không phân trang) | `REFEREES_LIST`   |
| GET    | `/admin/referees/:id`                      | `REFEREES_DETAIL` |
| POST   | `/admin/referees`                          | `REFEREES_CREATE` |
| PATCH  | `/admin/referees/:id`                      | `REFEREES_UPDATE` |
| DELETE | `/admin/referees/:id` (204)                | `REFEREES_DELETE` |

## Phụ thuộc

- `ClubsModule` (kiểm CLB tồn tại), entity `EventReferee` (kiểm hồ sơ còn nằm trong giải). Export `TypeOrmModule` cho `event-referees`.

## Luật nghiệp vụ chính

- Chỉ `name` bắt buộc; `level`, `nationality` không gửi thì lưu chuỗi rỗng; `birth_year` 1900..năm nay hoặc null; `club_id` null = chưa có đơn vị.
- `club_id` không có hoặc đã xóa → 404 `CLUB_NOT_FOUND`. Body PATCH rỗng → 400 `EMPTY_UPDATE`.
- Sửa hồ sơ không đổi bản chụp trong các giải (giải thấy cảnh báo `drift` rồi tự nhận đơn vị mới).
- Xóa hồ sơ đang nằm trong giải chưa kết thúc (`status <> 'ENDED'`) → 409 `REFEREE_IN_USE` (service tự đếm: khóa ngoại không chặn được xóa mềm).
