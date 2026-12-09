# Live

Trận laptop đang chấm: mở trận, giữ snapshot trong Redis local, phát trạng thái cho mọi tab (bàn trọng tài chính,
Display 1–3) qua Socket.IO. Lệnh lên cloud không gọi mạng ngay mà xếp vào outbox (lát gửi thật đọc hàng này).

## Dữ liệu sở hữu

- `venue:mat:current`: id trận đang chấm (một trận mỗi laptop).
- `venue:match:<id>:state`: snapshot trận (`ILiveSnapshot`, cùng hình dạng phần dùng chung của `LiveState` ở FE).
- `venue:outbox` (LIST, đầu hàng gửi trước): lệnh chờ gửi writer; `venue:outbox:error`: lỗi 4xx làm dừng hàng.

## API

| Method | Path                          | Ai gọi                        |
| ------ | ----------------------------- | ----------------------------- |
| POST   | `/api/venue/matches/:id/open` | FE bàn TTC (`x-desk-token`)   |
| GET    | `/api/venue/outbox`           | FE bàn TTC, người kiểm (curl) |
| WS     | `/socket.io` (origin venue)   | Mọi tab: `auth {role, token}` |

Socket: vai `desk` cần token bàn còn hạn, vai `display` không cần (venue chỉ nghe 127.0.0.1). Sai thì server phát
`auth_error {code}` rồi ngắt. Server chỉ phát một sự kiện `state {state, serverNow, outbox {pending, error}}`, khi tab
nối vào và sau mỗi thay đổi.

## Phụ thuộc

- Feature `day-package` (`DayPackageStore`: gói ngày, con trỏ trận đang chấm), feature `desk` (kiểm token bàn).

## Luật nghiệp vụ chính

- Mở trận ghi snapshot sạch, con trỏ và đúng một lệnh `open` (body đúng `OpenMatchDto` của writer) trong một MULTI.
- Mở lại đúng trận đang chấm → trả snapshot cũ, không thêm lệnh. Đang chấm trận khác → 409 `ANOTHER_MATCH_OPEN`
  (thử lại từ đầu: `node scripts/scoring-venue-local.mjs reset`). Trận đã đấu, BYE, chưa đủ hai góc → 409
  `MATCH_NOT_OPENABLE`; không có trong gói → 404 `MATCH_NOT_IN_DAY_PACKAGE`.
- Lệnh ghi chạy tuần tự bằng một promise trong RAM (một process duy nhất).
