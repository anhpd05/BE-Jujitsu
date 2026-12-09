# Pro

Nhánh PRO của CMS: hệ thống giải (league), võ sĩ PRO, event PRO đơn ngày + thẻ đấu, bảng xếp hạng. Khác giải phong
trào (giải → hạng mục → sơ đồ → trận): event PRO chỉ có một thẻ đấu xếp theo thứ tự, không dùng bảng `matches`.

## Dữ liệu sở hữu

- Bảng: `pro_leagues`, `pro_fighters`, `pro_events` (`league_id` → `pro_leagues`), `pro_bouts` (`event_id`,
  `red_fighter_id`, `blue_fighter_id`), `pro_rank_tables`, `pro_rank_rows` (`fighter_id` → `pro_fighters` SET NULL),
  bảng nối `pro_rank_counted_bouts` (trận đã cộng điểm vào bảng). Mọi bảng xóa mềm trừ bảng nối.

## API (prefix `/api/competition`, chỉ admin)

| Method              | Path                                              | Quyền                                                                    |
| ------------------- | ------------------------------------------------- | ------------------------------------------------------------------------ |
| GET, POST           | `/admin/pro/leagues`                              | `PRO_LEAGUES_LIST`, `PRO_LEAGUES_CREATE`                                 |
| PATCH, DELETE       | `/admin/pro/leagues/:id`                          | `PRO_LEAGUES_UPDATE`, `PRO_LEAGUES_DELETE`                               |
| GET, POST           | `/admin/pro/fighters`                             | `PRO_FIGHTERS_LIST`, `PRO_FIGHTERS_CREATE`                               |
| PATCH, DELETE       | `/admin/pro/fighters/:id`                         | `PRO_FIGHTERS_UPDATE`, `PRO_FIGHTERS_DELETE`                             |
| GET, POST           | `/admin/pro/events`                               | `PRO_EVENTS_LIST`, `PRO_EVENTS_CREATE`                                   |
| PATCH, DELETE       | `/admin/pro/events/:id`                           | `PRO_EVENTS_UPDATE`, `PRO_EVENTS_DELETE`                                 |
| POST                | `/admin/pro/events/:id/bouts`                     | `PRO_BOUTS_CREATE`                                                       |
| DELETE              | `/admin/pro/events/:id/bouts/:boutId`             | `PRO_BOUTS_DELETE`                                                       |
| POST                | `/admin/pro/events/:id/bouts/:boutId/move`        | `PRO_BOUTS_MOVE`                                                         |
| PUT                 | `/admin/pro/events/:id/bouts/:boutId/result`      | `PRO_BOUTS_RESULT`                                                       |
| GET, POST           | `/admin/pro/rankings`                             | `PRO_RANKINGS_LIST`, `PRO_RANKINGS_CREATE`                               |
| GET                 | `/admin/pro/point-rules`                          | `PRO_POINT_RULES_VIEW`                                                   |
| POST                | `/admin/pro/rankings/:id/recalculate`, `/publish` | `PRO_RANKINGS_RECALCULATE`, `PRO_RANKINGS_PUBLISH`                       |
| POST, PATCH, DELETE | `/admin/pro/rankings/:id/rows`, `/rows/:rowId`    | `PRO_RANKINGS_ADD_ROW`, `PRO_RANKINGS_POINTS`, `PRO_RANKINGS_REMOVE_ROW` |

Thêm/sửa gửi đủ trường (PATCH ghi đè cả bản ghi, form CMS gửi đủ). Thêm trả `{ id }`, còn lại 204.

## Phụ thuộc

- Không dùng feature khác. Lib: `@org/guards`, `@org/configuration`.

## Luật nghiệp vụ chính

- Thành tích võ sĩ = `base_*` + kết quả trên thẻ đấu, tính mỗi lần đọc. Sửa võ sĩ gửi thành tích tổng; tổng thấp hơn số
  trận đã ghi → 400 `RECORD_BELOW_CARD`.
- Xóa: league còn event → 409 `LEAGUE_IN_USE`; võ sĩ đang trên thẻ đấu → 409 `FIGHTER_IN_USE`; event có kết quả →
  409 `EVENT_HAS_RESULTS`; trận có kết quả → 409 `BOUT_HAS_RESULT`; sửa hoặc xóa kết quả đã tính điểm → 409 `RESULT_COUNTED`.
- Thẻ đấu: event `ENDED` không thêm trận (409 `EVENT_ENDED`); hai góc khác võ sĩ (400 `SAME_FIGHTER`); một võ sĩ một
  trận mỗi event (409 `FIGHTER_ALREADY_ON_CARD`); chỉ một main event, main event mới đứng cuối, trận thường chen trước
  main event. Sửa thẻ khóa dòng event (`pessimistic_write`).
- Kết quả: hòa đi với hình thức `DRAW` (400 `DRAW_MISMATCH`); winner, method cùng null hoặc cùng có (400
  `RESULT_INCOMPLETE`).
- "Tính lại điểm": cộng `PRO_RANK_POINTS_WIN` (+ `PRO_RANK_POINTS_SUBMISSION_BONUS` khi khóa siết) cho người thắng có
  dòng trong bảng; trận hòa hoặc không có võ sĩ nào trong bảng thì để lần sau; sắp lại theo điểm, ghi `move`.
- `start` của event là giờ VN dạng `YYYY-MM-DDTHH:mm`, lưu `timestamptz`.
