# Athlete profiles

Hồ sơ VĐV công khai cho tab Võ sĩ của app khán giả. Chỉ đọc, không sở hữu bảng nào.

## Dữ liệu đọc

- Postgres: `athletes` (+ `clubs`), `registrations` (+ `events`, `categories`, `disciplines`), `matches`.
- Mongo: collection video (`Video`) để biết lần thi nào có video (gắn VĐV trong giải đó, hoặc gắn một trận).

## API (prefix `/api/competition`, `@Public`)

| Method | Path                                                | Trả về                                                                                                                |
| ------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/athletes?search=&discipline=&page=&limit=` | trang VĐV: `full_name`, `club_name`, `avatar_url`, `division`, `disciplines[]`, `gold_medals`, `has_profile`          |
| GET    | `/public/athletes/disciplines`                      | mã các loại hình có VĐV trong danh sách, theo bảng chữ cái: `["FIGHTING", "JJ_GI"]`                                   |
| GET    | `/public/athletes/:id`                              | `age`, `first_year`, `last_year`, `stats`, `medals`, `career[]` (kèm `matches[]`, `has_video`, `is_live`), `rivals[]` |

## Luật

- Chỉ VĐV đang hoạt động có hồ sơ `CONFIRMED` ở giải `is_public`; không có thì 404 `ATHLETE_NOT_FOUND`.
- Danh sách xếp VĐV có `avatar_url` trước, rồi theo tên, rồi theo id (thứ tự cố định để không lặp, sót giữa hai trang).
- `search` tìm trong họ tên và tên đoàn, bỏ dấu cả hai phía: `duc anh` ra "Đức Anh". Không cần extension `unaccent`.
- Sơ đồ chưa công bố (`bracket_state` khác `PUBLISHED`): lần thi vẫn hiện nhưng không có trận, huy chương.
- Thành viên đội ra sàn bằng hồ sơ trưởng đội (`parent_id`).
- Huy chương: loại trực tiếp vàng/bạc theo chung kết, đồng cho hai người thua bán kết; vòng tròn trao khi mọi trận đã
  xong, xếp theo số trận thắng rồi số trận thua.
- **Không bao giờ trả** `cccd`, ảnh CCCD, `dob` (chỉ trả tuổi).

## Phụ thuộc

- `AthletesModule`, `RegistrationsModule`, `MatchesModule` (Repository), `matches.utils` (`formatRoundLabel`).
- Không đặt trong `athletes`: `videos` đã import `athletes`, thêm chiều ngược lại thành vòng.
- Được dùng bởi `home` (VĐV nổi bật trên trang chủ app).
