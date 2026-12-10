# Venue chấm điểm tại sân (`apps/scoring-venue`)

Laptop đặt ở sân chạy `scoring-venue` (NestJS + Socket.IO) với Redis local. Bàn trọng tài chính, Tablet đồng hồ, máy
giám định J1–J3 và màn chiếu Display 1–3 nối vào laptop qua LAN; mất Internet vẫn chấm trọn trận. Lệnh lên cloud
(`open`, `round`, `finish`) xếp vào outbox trong Redis, có mạng thì gửi dần lên writer
([api-scoring.md](api-scoring.md) mục 2, kênh V); writer lưu phiếu vào Mongo `match_scores` và phát E1 để
`competition` chốt trận.

Venue **không deploy lên VPS**. Hợp đồng đầy đủ (khóa Redis, sự kiện socket, payload, mã lỗi, luật đồng hồ và phiếu):
[apps/scoring-venue/src/features/matches/context.md](../apps/scoring-venue/src/features/matches/context.md); gói ngày:
[day-package/context.md](../apps/scoring-venue/src/features/day-package/context.md); phiên bàn:
[desk/context.md](../apps/scoring-venue/src/features/desk/context.md).

## 1. Dựng trên laptop

1. Redis local (AOF, cổng `127.0.0.1:6390`):

   ```bash
   docker compose -f docker-compose.venue.yml up -d
   ```

2. Chép `apps/scoring-venue/.env.example` thành `apps/scoring-venue/.env`, điền theo chú thích trong file:
   `VENUE_API_KEY` (khóa kênh V, không in, không đưa xuống FE), `VENUE_DESK_CODE` (mã bàn), `EVENT_ID`,
   `DAY_PACKAGE_FILE`, `OUTBOX_SEND`, `CORS_ORIGIN`, `HOST`.
3. Kéo gói ngày từ writer production (cần Internet, làm trước giờ thi đấu; BTC công bố lại lịch thì kéo lại):

   ```bash
   node scripts/scoring-venue-local.mjs pull <eventId> <day>
   ```

4. Chạy venue: `npx nx serve scoring-venue` (cổng 3006, prefix `/api/venue`, kiểm `GET /api/venue/health`).
5. FE (`BaseWeb-Jujitsu`): `NEXT_PUBLIC_VENUE_URL=http://localhost:3006/api/venue` và thêm `venue` vào
   `NEXT_PUBLIC_REAL_SERVICES` (xem `.env.example` của FE). Màn bàn: `/headjudge/scoreSystem`; giám định:
   `/judge/login`; màn chiếu: `/headjudge/display1..3`, `/headjudge/observer`; Tablet: `/headjudge/tablet`.
6. Chấm qua LAN (điện thoại, tablet giám định cùng Wi-Fi với laptop): mặc định venue chỉ nghe `127.0.0.1`, máy khác
   không nối được. Lấy IP LAN của laptop (`ipconfig`, ví dụ `192.168.50.10`) rồi đặt:

   | File                                        | Dòng                                                        |
   | ------------------------------------------- | ----------------------------------------------------------- |
   | `apps/scoring-venue/.env`                   | `HOST=0.0.0.0`, `CORS_ORIGIN=http://192.168.50.10:3010`     |
   | FE `BaseWeb-Jujitsu/.env.development.local` | `NEXT_PUBLIC_VENUE_URL=http://192.168.50.10:3006/api/venue` |

   Chạy lại venue và FE. Mọi máy, kể cả bàn trên laptop, mở `http://192.168.50.10:3010/...`: `CORS_ORIGIN` chỉ nhận
   một origin nên mở bằng `localhost` sẽ không nối được venue. FE dev tự cho phép host của `NEXT_PUBLIC_VENUE_URL`
   (`allowedDevOrigins` trong `next.config.ts`). Firewall Windows phải cho `node.exe` nhận kết nối vào (Windows hỏi
   lần đầu chạy); đổi mạng Wi-Fi thì IP đổi, phải sửa lại hai file trên.

## 2. Công tắc `OUTBOX_SEND`

| Giá trị          | Dùng khi                         | Hành vi                                                                                                                                                 |
| ---------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off` (mặc định) | Dev, thử tay, chấm lại nhiều lần | Lệnh chỉ xếp hàng trong Redis, không gọi writer                                                                                                         |
| `on`             | Thi đấu thật, nghiệm thu         | Gửi lệnh đầu hàng trước; mất mạng, 5xx, 408, 429 thì giữ lệnh và gửi lại sau 1, 2, 4, 8, 15 giây; 4xx khác thì dừng hàng, bàn hiện lỗi và nút "Gửi lại" |

Trước khi chuyển `off` → `on`: hàng còn lệnh thử thì xoá bằng `reset` (mục 3), nếu không các lệnh thử sẽ lên cloud.

## 3. Lệnh tiện ích

| Lệnh                                                        | Việc                                                                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `node scripts/scoring-venue-local.mjs pull <eventId> <day>` | Kéo gói ngày về file JSON (mặc định `apps/scoring-venue/data/day-package-<eventId>-<day>.json`, đổi bằng `OUT=`)                          |
| `node scripts/scoring-venue-local.mjs reset`                | Xoá trận đang chấm, mọi khóa `venue:match:*`, PIN, phiên giám định, outbox (giữ phiên bàn); từ chối khi `OUTBOX_SEND=on` mà hàng còn lệnh |
| `node scripts/scoring-venue-local.mjs outbox [skip]`        | In hàng chờ và lỗi đang dừng hàng; `skip` bỏ lệnh đầu hàng mà cloud từ chối hẳn, rồi bàn bấm "Gửi lại"                                    |
| `GET /api/venue/outbox`                                     | `{pending, error, items}` của hàng chờ                                                                                                    |

## 4. Luồng một trận

```mermaid
sequenceDiagram
  participant B as Bàn TTC
  participant V as Venue (Redis)
  participant J as Giám định J1–J3
  participant W as Writer (cloud)
  B->>V: POST /matches/:id/open
  V-->>W: outbox open
  B->>V: POST /pins, approve_judge
  J->>V: submit_pin, score_update, score_submit
  B->>V: timer_start … hết giờ (nghỉ 60 s tự chạy sau 5 s)
  B->>V: score_approve, confirm_round
  V-->>W: outbox round
  B->>V: update_match_result, next_match
  V-->>W: outbox finish, open trận kế
```

Đồng hồ phụ: takedown 20 giây, nghỉ giữa hiệp 60 giây, y tế 180 giây mỗi góc cả trận (`takedown_*`, `break_*`,
`medical_*`, tên lệnh như MMA). Ghi kết quả xong bàn gọi `next_match`: trận kế đủ hai góc đầu tiên trong sàn được mở,
ghế giám định còn phiên chép sang; hết trận thì ack `next: null`.

## 5. Nghiệm thu đã chạy

Giải 10 và 14 dưới đây là giải thử, đã xoá khi dọn dữ liệu ngày 10/12/2026.

- 10/12/2026, `OUTBOX_SEND=on`, giải 14 "Giải Cúp CLB Jujitsu 2026" (loại hình 2 hiệp × 30 giây, 3 trận vòng tròn):
  trận 279 chấm 2 hiệp × 3 phiếu, duyệt, kết quả Đỏ thắng điểm, tự mở trận 278; outbox về 0. Mongo `match_scores`
  trận 279 đủ 2 hiệp × 3 phiếu và kết quả; `competition` trận 279 `FINISHED`, trận 278 `FIGHTING`.
- 09/12/2026, trận 24 (giải 10): chấm khi writer không với tới (backoff trong log), có mạng lại thì `open`, `round`,
  `finish` lên hết, outbox 0; `finish` sai chèn tay → 409 `RESULT_ALREADY_RECORDED`, bàn hiện lỗi và "Gửi lại".

## 6. Rủi ro đã biết

- Writer ghi theo thứ tự lệnh đến, không theo phiên bản: phiếu hiệp gửi lại sau khi quá giờ chờ có thể tới writer sau
  bản bàn vừa sửa cùng hiệp và đè lên. Sửa cần số phiên bản phía writer.
- Một laptop một sàn, một process (hàng ghi tuần tự trong RAM).
