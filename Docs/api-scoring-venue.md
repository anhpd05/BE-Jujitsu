# Venue chấm điểm tại sân (`apps/scoring-venue`)

Laptop đặt ở sân chạy `scoring-venue` (NestJS + Socket.IO) với Redis local. Bàn trọng tài chính, Tablet đồng hồ, máy
giám định J1–J3 và màn chiếu Display 1–3 nối vào laptop qua LAN; mất Internet vẫn chấm trọn trận. Lệnh lên cloud
(`open`, `round`, `finish`, `abort` khi bàn rời sàn) xếp vào outbox trong Redis, có mạng thì gửi dần lên writer
([api-scoring.md](api-scoring.md) mục 2, kênh V); writer lưu phiếu vào Mongo `match_scores` và phát E1 để
`competition` chốt trận.

Có hai cách chạy, cùng code, khác biến môi trường:

| Cách               | Dùng khi                                        | Máy chấm nối vào                              | Gói ngày                                                                        |
| ------------------ | ----------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------- |
| Laptop sân (mục 1) | Thi đấu thật, phải chấm tiếp khi mất Internet   | Wi-Fi/router chung với laptop                 | File do `pull` kéo về (`DAY_PACKAGE_FILE`), hoặc nút "Tải lịch" khi có Internet |
| VPS (mục 7)        | Demo, test tay: chỉ cần Internet (4G cũng được) | `https://anhpddev.com` → `venue.anhpddev.com` | Bàn chọn giải ở màn Chọn sàn (nút "Tải lịch"), venue kéo mọi ngày               |

Hợp đồng đầy đủ (khóa Redis, sự kiện socket, payload, mã lỗi, luật đồng hồ và phiếu):
[apps/scoring-venue/src/features/matches/context.md](../apps/scoring-venue/src/features/matches/context.md); gói ngày:
[day-package/context.md](../apps/scoring-venue/src/features/day-package/context.md); phiên bàn:
[desk/context.md](../apps/scoring-venue/src/features/desk/context.md).

## 1. Dựng trên laptop

1. Cần Docker Desktop đang chạy. Redis local (AOF, cổng `127.0.0.1:6390`) nằm trong `docker-compose.venue.yml`, bật
   cùng venue ở bước 4.
2. Chép `apps/scoring-venue/.env.example` thành `apps/scoring-venue/.env`, điền theo chú thích trong file:
   `VENUE_API_KEY` (khóa kênh V, không in, không đưa xuống FE), `VENUE_DESK_CODE` (mã bàn), `EVENT_ID` (chỉ cần khi có
   `DAY_PACKAGE_FILE`), `DAY_PACKAGE_FILE`, `OUTBOX_SEND`, `CORS_ORIGIN` (một hoặc nhiều origin cách nhau dấu phẩy), `HOST`.
3. Kéo gói ngày từ writer production (cần Internet, làm trước giờ thi đấu; BTC công bố lại lịch thì kéo lại):

   ```bash
   node scripts/scoring-venue-local.mjs pull <eventId> <day>
   ```

4. Chạy venue (cổng 3006, prefix `/api/venue`, kiểm `GET /api/venue/health`), chọn một trong hai cách:

   | Cách              | Dùng khi                              | Lệnh                                                                                            |
   | ----------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------- |
   | Docker (một lệnh) | Thi đấu, demo, bảo vệ                 | `docker compose -f docker-compose.venue.yml up -d --build`                                      |
   | `nx serve`        | Sửa code venue (tự build lại khi lưu) | `docker compose -f docker-compose.venue.yml up -d venue-redis` rồi `npx nx serve scoring-venue` |

   Cách Docker build image từ code đang có trên máy (`Dockerfile`, `APP=scoring-venue`; lần đầu lâu vì `npm ci` cả
   monorepo, nên build trước ngày thi đấu khi còn mạng), đọc biến từ `apps/scoring-venue/.env` và chỉ ghi đè
   `REDIS_URL=redis://venue-redis:6379`, `HOST=0.0.0.0`, `PORT=3006`, `CORS_ORIGIN` (web của gói, xem bước 6). Cổng
   3006, 3010 mở trên mọi địa chỉ của laptop. Sửa code thì chạy lại lệnh có `--build`.

   | Việc                                         | Lệnh                                                               |
   | -------------------------------------------- | ------------------------------------------------------------------ |
   | Trạng thái (`healthy` là venue đã nối Redis) | `docker compose -f docker-compose.venue.yml ps`                    |
   | Log venue, gồm outbox gửi lên writer         | `docker compose -f docker-compose.venue.yml logs -f scoring-venue` |
   | Tắt (giữ dữ liệu)                            | `docker compose -f docker-compose.venue.yml down`                  |

   Hai cách dùng chung cổng 3006: tắt cách này trước khi bật cách kia.

   Cách Docker bật luôn web chấm điểm (service `web`, build từ `../BaseWeb-Jujitsu`) ở `http://localhost:3010`, nên bỏ
   qua bước 5. Web gọi venue ở `http://localhost:3006/api/venue` và chuyển `/api/*` (đăng nhập, danh sách giải) tới
   gateway production qua máy chủ Next, giống `npm run dev`.

5. FE khi chạy venue bằng `nx serve` (`BaseWeb-Jujitsu`, `npm run dev`): `NEXT_PUBLIC_VENUE_URL=http://localhost:3006/api/venue` và thêm `venue` vào
   `NEXT_PUBLIC_REAL_SERVICES` (xem `.env.example` của FE). Màn bàn: `/headjudge/scoreSystem`; giám định:
   `/judge/login`; màn chiếu: `/headjudge/display1..3`, `/headjudge/observer`; Tablet: `/headjudge/tablet`.
6. Chấm qua LAN (điện thoại, tablet giám định cùng Wi-Fi với laptop): mặc định venue chỉ nghe `127.0.0.1`, máy khác
   không nối được. Lấy IP LAN của laptop (`ipconfig`, ví dụ `192.168.50.10`) rồi đặt (chạy bằng Docker thì bỏ cả bảng
   dưới, chỉ cần một biến: `$env:VENUE_LAN_IP="192.168.50.10"` trong PowerShell rồi
   `docker compose -f docker-compose.venue.yml up -d --build`; compose tự đặt địa chỉ venue cho web và `CORS_ORIGIN`):

   | File                                        | Dòng                                                        |
   | ------------------------------------------- | ----------------------------------------------------------- |
   | `apps/scoring-venue/.env`                   | `HOST=0.0.0.0`, `CORS_ORIGIN=http://192.168.50.10:3010`     |
   | FE `BaseWeb-Jujitsu/.env.development.local` | `NEXT_PUBLIC_VENUE_URL=http://192.168.50.10:3006/api/venue` |

   Chạy lại venue và FE. Mọi máy, kể cả bàn trên laptop, mở `http://192.168.50.10:3010/...`: mở bằng `localhost` thì
   phải thêm `http://localhost:3010` vào `CORS_ORIGIN` (cách nhau dấu phẩy). FE dev tự cho phép host của `NEXT_PUBLIC_VENUE_URL`
   (`allowedDevOrigins` trong `next.config.ts`). Firewall Windows phải cho `node.exe` nhận kết nối vào (Windows hỏi
   lần đầu chạy); đổi mạng Wi-Fi thì IP đổi, phải sửa lại hai file trên.

## 2. Công tắc `OUTBOX_SEND`

| Giá trị          | Dùng khi                         | Hành vi                                                                                                                                                 |
| ---------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off` (mặc định) | Dev, thử tay, chấm lại nhiều lần | Lệnh chỉ xếp hàng trong Redis, không gọi writer                                                                                                         |
| `on`             | Thi đấu thật, nghiệm thu         | Gửi lệnh đầu hàng trước; mất mạng, 5xx, 408, 429 thì giữ lệnh và gửi lại sau 1, 2, 4, 8, 15 giây; 4xx khác thì dừng hàng, bàn hiện lỗi và nút "Gửi lại" |

Trước khi chuyển `off` → `on`: hàng còn lệnh thử thì xoá bằng `reset` (mục 3), nếu không các lệnh thử sẽ lên cloud.

## 3. Lệnh tiện ích

| Lệnh                                                        | Việc                                                                                                                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node scripts/scoring-venue-local.mjs pull <eventId> <day>` | Kéo gói ngày về file JSON (mặc định `apps/scoring-venue/data/day-package-<eventId>-<day>.json`, đổi bằng `OUT=`)                                                       |
| `node scripts/scoring-venue-local.mjs reset`                | Xoá trận đang chấm, ghế chờ `venue:seats:carry`, mọi khóa `venue:match:*`, PIN, phiên giám định, outbox (giữ phiên bàn); từ chối khi `OUTBOX_SEND=on` mà hàng còn lệnh |
| `node scripts/scoring-venue-local.mjs outbox [skip]`        | In hàng chờ và lỗi đang dừng hàng; `skip` bỏ lệnh đầu hàng mà cloud từ chối hẳn, rồi bàn bấm "Gửi lại"                                                                 |
| `GET /api/venue/outbox`                                     | `{pending, error, items}` của hàng chờ                                                                                                                                 |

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

**Rời sàn:** trận vừa mở (kể cả trận `next_match` tự mở) chưa duyệt hiệp nào thì bàn bấm nút `LEAVE MAT` (`POST
/matches/:id/leave`): venue xóa trận khỏi Redis, gửi `abort` lên writer (competition trả trận về `SCHEDULED`), ghế
giám định còn phiên chờ ở `venue:seats:carry` và đi theo sang trận mở kế. Đã duyệt hiệp → 409
`MATCH_HAS_APPROVED_ROUNDS`, phải chấm hết trận. Quay lại sàn cũ: thẻ sàn hiện trận chờ đấu kế tiếp.

**Chọn giải:** `POST /event {eventId}` (cần `x-desk-token`): venue đọc lịch công khai của giải để biết ngày nào
có trận (giải ẩn → 404 `EVENT_NOT_FOUND`), rồi kéo gói các ngày đó từ writer cùng lúc (cả lần tối đa 8 giây); ngày
writer báo chưa công bố bỏ qua.
Từ chối khi đang có lần tải khác (`EVENT_SWITCH_IN_PROGRESS`) hoặc còn trận đang chấm (`ANOTHER_MATCH_OPEN`). Còn lệnh
chưa lên cloud vẫn tải được: lệnh gửi tiếp như cũ, trận đã chốt trên laptop vẫn hiện đã đấu; trận kế cần người thắng
của trận chưa lên cloud thì tải lại sau khi "Đã đồng bộ". Đổi sang giải khác thì ghế chờ và trận đã xong trên sàn bị
bỏ: giám định phải ghép PIN lại (PIN và yêu cầu ghép tạo ở giải cũ bị từ chối).

**Rời sàn nhưng trận do venue khác giữ:** writer trả 409 `STALE_OPEN_ID` cho lệnh `abort` khi trên cloud trận đang đấu
theo lần mở khác (ví dụ bàn trên `venue.anhpddev.com` mở trận rồi bỏ đó). Venue bỏ lệnh đó, gửi tiếp các lệnh sau, bàn
hiện cảnh báo vàng tới khi bấm "Đã xem". Muốn trận về chờ đấu thì rời sàn ở venue đang giữ trận, hoặc vào chấm trận đó
trên laptop này (lần mở mới giành trận). Mỗi giải chỉ nên chấm trên một venue.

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
- Một laptop một sàn, một process (hàng ghi tuần tự trong RAM). Venue trên VPS cũng chỉ một container: một giải (mọi ngày đã công bố), một trận
  một lúc.
- Chỉ giải công khai đã công bố lịch mới tải được (lịch công khai trả 404 cho giải ẩn).
- `OUTBOX_SEND=off`: lệnh chỉ dồn trong outbox, không lên cloud; dọn bằng `node scripts/scoring-venue-local.mjs reset`.
- Hàng lên cloud đang dừng (lệnh bị writer từ chối): mọi lệnh sau, của mọi sàn, chờ tới khi bàn "Gửi lại" thành công
  hoặc kỹ thuật bỏ lệnh (`outbox skip`). Chấm và tải lịch trên laptop vẫn chạy.
- Venue trên VPS mở ra Internet; `/desk/login` chưa giới hạn số lần thử, nên `VENUE_DESK_CODE` trên VPS phải là chuỗi
  ngẫu nhiên dài (≥ 16 ký tự).
- Laptop khởi động lại với `DAY_PACKAGE_FILE` cũ thì file thắng cho cùng ngày: lịch ngày đó mà bàn vừa kéo mới hơn bằng
  "Tải lịch" bị thay bằng bản trong file, không có cảnh báo. Sau khi BTC công bố lại, kéo lại file
  (`node scripts/scoring-venue-local.mjs pull <eventId> <day>`), hoặc bấm "Tải lịch" lần nữa sau khi khởi động lại.

## 7. Venue trên VPS (demo không cần router)

Service `scoring-venue` và `venue-redis` (AOF, volume `venue-redis-data`) trong `docker-compose.apps.yml`, deploy cùng
5 service kia khi push `main` (image `ghcr.io/anhpd05/be-jujitsu-scoring-venue`). Venue gọi writer trong mạng nội bộ
(`http://scoring:3005/api/scoring/venue`), `OUTBOX_SEND=on`: phiếu và kết quả lên writer thật; danh sách ngày lấy từ
`COMPETITION_PUBLIC_URL` (compose đặt địa chỉ nội bộ của competition).

**Làm một lần:**

1. Hostinger hPanel → Domains → `anhpddev.com` → DNS: thêm bản ghi `A`, tên `venue`, trỏ IP công khai của VPS (cùng IP
   của bản ghi `api`).
2. Coolify → resource `be-jujitsu` → Environment Variables, điền **trước khi** push `main` (thiếu thì deploy báo
   `required variable ... is missing a value`):

   | Biến              | Giá trị                                                     |
   | ----------------- | ----------------------------------------------------------- |
   | `VENUE_DESK_CODE` | Mã bàn, chuỗi ngẫu nhiên ≥ 16 ký tự (`openssl rand -hex 8`) |

   `VENUE_API_KEY` dùng lại `SCORING_VENUE_API_KEY` đã có.

3. Coolify → service `scoring-venue` → Domains: `https://venue.anhpddev.com:3006` (`:3006` là cổng trong container,
   người dùng vẫn vào cổng 443; giao diện có ô Protocol riêng thì ô Domain chỉ ghi `venue.anhpddev.com:3006`). Lưu rồi
   Deploy. Kiểm `https://venue.anhpddev.com/api/venue/health`.
4. FE trên Hostinger: đặt `NEXT_PUBLIC_VENUE_URL=https://venue.anhpddev.com/api/venue`, thêm `venue,scoring` vào
   `NEXT_PUBLIC_REAL_SERVICES`, build lại (xem `BaseWeb-Jujitsu/docs/hosting.md`).

**Chọn giải:** bàn vào màn Chọn sàn, chọn giải, bấm "Tải lịch"; tab ngày hiện mọi ngày đã công bố. BTC sửa lịch thì
bấm "Tải lịch" lại (khi không còn trận đang chấm và outbox về 0). Lịch đã chọn lưu trong `venue-redis`, deploy lại vẫn
còn.

**Lúc demo:** mọi máy mở `https://anhpddev.com`: bàn `/headjudge/scoreSystem` (nhập `VENUE_DESK_CODE`), giám định
`/judge/login`, màn chiếu `/headjudge/display1..3`, `/headjudge/observer`, Tablet `/headjudge/tablet`.

**Xóa trận đang chấm:** trận vừa mở chưa duyệt hiệp: dùng nút `LEAVE MAT` (rời sàn) trên bàn (venue gửi `abort`,
competition trả trận về chờ đấu). Lệnh dưới đây chỉ dùng khi venue kẹt; nó **không** gửi `abort`, nên trận còn
`FIGHTING` trên cloud: sau đó mở lại chính trận đó trên bàn rồi bấm `LEAVE MAT`.
`venue-redis` không mở cổng nên `scoring-venue-local.mjs reset` không chạy từ máy dev. Làm bằng Coolify → service
`venue-redis` → Terminal, cùng việc như `reset`:

```sh
redis-cli llen venue:outbox   # phải là 0: còn lệnh thì chờ gửi xong, xóa là mất kết quả cần lên writer
for p in 'venue:match:*' 'venue:pin:*' 'venue:pin-pending:*' 'venue:judge-session:*'; do
  redis-cli --scan --pattern "$p" | xargs -r redis-cli del
done
redis-cli del venue:slot:match venue:seats:carry venue:outbox:error
```

Rồi F5 các tab. Trận đã có kết quả trên writer không chấm lại được (`RESULT_ALREADY_RECORDED`); chọn trận khác.
