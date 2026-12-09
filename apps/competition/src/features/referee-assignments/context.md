# Referee assignments

Phân công trọng tài theo kiểu mma, bản rút gọn: xem ghế của từng trận trong ngày và **bốc thăm giám định tại trận**. BTC chọn trọng tài đài (REF) của trận, hệ thống bốc ba giám định (J1, J2, J3) từ các trọng tài của giải rồi ghi luôn bốn ghế; bốc lại thì ghi đè. Không có roster theo sàn, vai cố định (trưởng sàn, checkvar), xếp tự động, duyệt chính thức hay xuất Excel.

## Dữ liệu sở hữu

- `match_seats` (xóa mềm): ghế của một trận. `role` J1 | J2 | J3 | REF, `event_referee_id` null = ghế trống, `source` AUTO (bốc thăm) | MANUAL. Unique (`match_id`, `role`) giữa dòng chưa xóa.
- Hai bảng `slot_referees` và `match_fixed_roles` của bản đầu (roster, vai cố định) không còn entity nhưng còn trên DB chung: chưa DROP, chờ nhóm đồng ý.

## API (prefix `/api/competition`, chỉ admin)

| Method | Path                                             | Quyền                      |
| ------ | ------------------------------------------------ | -------------------------- |
| GET    | `/admin/events/:eventId/referee-assignment?day=` | `REFEREE_ASSIGNMENTS_VIEW` |
| POST   | `/admin/matches/:matchId/referee-draw` (200)     | `REFEREE_ASSIGNMENTS_DRAW` |

Body bốc thăm: `{ referee_id }` (trọng tài đài, id trọng tài của giải). Trả `{ match_id, referee_id, judges: {J1,J2,J3}, chances: [{referee_id, chance}], saved: true }`.

## Cấu trúc

- `rules/crew-rules.ts`: luật ê-kíp FJ18 (chuỗi đủ tổ ≤ 1, cặp gần đủ tổ ≤ 2, lặp ô), port từ mma.
- `rules/judge-draw.ts`: liệt kê bộ ba × hoán vị, xếp theo chi phí [cùng đơn vị với VĐV, phạt ê-kíp, vượt tải], chọn ngẫu nhiên trong nhóm hòa; tỉ lệ trúng của một người = số cách tốt nhất có người đó / tổng số cách.
- `assignment-loader.ts`: nạp sàn, trận đã công bố, ghế và trọng tài của một ngày. `referee-assignments.service.ts`: màn xem và bốc thăm.

## Luật nghiệp vụ chính

- Chỉ làm việc khi lịch đã công bố (`MATCH_NOT_PUBLISHED`) và giải chưa kết thúc (`EVENT_ENDED`). Trận không còn `SCHEDULED` bị khóa (`MATCH_LOCKED`).
- Ứng viên giám định: mọi trọng tài của giải, trừ trọng tài đài của trận và người đang có ghế ở trận khác trùng giờ (mọi sàn trong ngày). Trọng tài đài không thuộc giải → 409 `REFEREE_NOT_IN_EVENT`; đang bận trận khác cùng giờ → 409 `REFEREE_BUSY`; ít hơn 3 ứng viên → 409 `DRAW_POOL_TOO_SMALL`.
- Người có đơn vị trùng đơn vị của VĐV (và không trung lập) bị đẩy xuống cuối khi bốc, và hiện cảnh báo trùng đơn vị ở FE. Trọng tài chưa có đơn vị vẫn bốc được.
- Bốc thăm chạy trong transaction có khóa dòng giải nên hai người bốc cùng lúc không đè nhau.
- Gỡ trọng tài khỏi giải bị chặn nếu còn giữ ghế (`EVENT_REFEREE_HAS_ASSIGNMENTS`, bên `event-referees`).

## Chưa làm

- Không đồng bộ ghế sang service chấm điểm: màn chấm chỉ cần hiển thị J1, J2, J3 từ dữ liệu phân công này.
