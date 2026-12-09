# weigh-in — cân võ sĩ theo ngày thi đấu

Tham khảo luồng cân của mma-be (`weigh-in-service.js`), viết lại cho competition (Postgres, lịch sàn đã công bố).

## Ý tưởng

- **Buổi cân = một ngày thi đấu** (`slots.day_number`). Trận của ngày là các trận có `matches.slot_id` (lịch ĐÃ công bố) thuộc sàn của ngày đó, trừ trận BYE. Giải chưa công bố lịch (`events.schedule_published_at` null): danh sách trả `null`, chi tiết trả 409 `SCHEDULE_NOT_PUBLISHED`.
- **Một hồ sơ cân một lần mỗi ngày**: bảng `weigh_ins` khóa (giải, hồ sơ, ngày) — số cân, giờ cân, kết quả `PASS`/`FAIL`, `committed_at`. Khác mma-be (cờ nháp ở Redis): nháp lưu thẳng DB nên không mất khi restart.
- **Chốt cân** (`commit`): với mỗi trận `SCHEDULED` của ngày
  - hai góc `PASS` → đánh thường (OK);
  - một góc `FAIL` → góc kia thắng `WALKOVER` qua `MatchesService.recordResult` (người thắng vào trận kế như ghi kết quả thường), mô tả "Thắng do đối thủ rớt cân";
  - còn góc chưa có người / chưa cân → **giữ chờ** (HELD);
  - hai góc `FAIL` → **giữ chờ** (NO_WINNER): hệ thống không có kết quả "không người thắng", BTC phải xử lý tay.
    Sau đó khóa (`committed_at`) dòng cân của mọi trận đã xử lý. Chạy lại được: trận đã xong bị bỏ qua. Trả `{ held }`.
- Dòng cân đã khóa, hoặc hồ sơ mà mọi trận trong ngày đã xong: sửa trả 409 `WEIGH_COMMITTED`.
- Giới hạn cân (`limit_kg`) lấy từ `categories.weight_class` ("60" → 60; "+94" hoặc không chia cân → null). Chỉ để hiển thị, không chặn nhập.

## API (CMS, `@AdminRoute`)

| Route | Quyền | Việc |
|---|---|---|
| `GET /admin/events/:eventId/weigh-in/days` | `WEIGH_IN_LIST` | Các buổi cân + tiến độ; `null` nếu chưa công bố lịch |
| `GET /admin/events/:eventId/weigh-in/days/:day` | `WEIGH_IN_DETAIL` | `{ summary, corners[] }` mọi góc của trận trong ngày |
| `PATCH /admin/events/:eventId/weigh-in/days/:day/entries` | `WEIGH_IN_SAVE` | Body `{ entries: [{ registration_id, weigh_time?, weight_kg?, status? }] }`, 204. Trường không gửi = giữ, `null` = xóa |
| `POST /admin/events/:eventId/weigh-in/days/:day/commit` | `WEIGH_IN_COMMIT` | Chốt cân, trả `{ held }` |

Response snake_case; FE `src/api/competition/weigh-in.ts` đổi sang camelCase. `entry_id` của góc chính là id hồ sơ đăng ký.

## Lỗi

404 `EVENT_NOT_FOUND`, `DAY_NOT_FOUND`; 409 `SCHEDULE_NOT_PUBLISHED`, `WEIGH_COMMITTED`, và các lỗi của ghi kết quả khi chốt (`NEXT_MATCH_STARTED`…); 400 `REGISTRATION_NOT_IN_DAY`, `DUPLICATE_ENTRY`, `INVALID_ID`.
