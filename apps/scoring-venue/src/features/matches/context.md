# Matches

Trận laptop đang chấm: mở trận, đồng hồ hiệp, ghép ghế giám định, phiếu điểm; giữ dữ liệu trong Redis local, phát
trạng thái cho mọi tab (bàn trọng tài chính, Tablet, máy giám định, Display 1–3) qua Socket.IO. Lệnh lên cloud không
gọi mạng trong lúc chấm mà xếp vào outbox; `OutboxService` gửi dần lên writer khi `OUTBOX_SEND=on`.

## File

| File                     | Việc                                                                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `matches.service.ts`     | Mở trận, đọc các khóa của trận, outbox, giám định online, hàng lệnh tuần tự `exclusive`                                                         |
| `timers.service.ts`      | Lệnh `timer_*`, `takedown_*`, `break_*`, `medical_*`, hẹn giờ hết hiệp / takedown / nghỉ, khôi phục khi khởi động lại; hàm thuần đồng hồ ở cuối |
| `judges.service.ts`      | Tạo PIN, `submit_pin`, duyệt / từ chối / gỡ ghế, phiên ghế                                                                                      |
| `scores.service.ts`      | `score_update/submit/reopen`; `computeDerived` và luật phiếu của MMA ở cuối file                                                                |
| `matches.controller.ts`  | `POST /matches/:id/open`, `POST /matches/:id/leave`, `POST /event`, `GET /outbox`, `POST /outbox/retry`, `POST /outbox/warning/clear`           |
| `outbox.service.ts`      | Vòng gửi outbox lên writer (`OUTBOX_SEND=on`): thứ tự, gửi lại, dừng hàng khi bị từ chối, bỏ lệnh rời trận cloud không nhận kèm cảnh báo        |
| `judges.controller.ts`   | `POST /pins`                                                                                                                                    |
| `matches.gateway.ts`     | Socket: xác thực vai, phát `state`, nhận mọi lệnh                                                                                               |
| `matches.utils.ts`       | Hàm thuần nhiều service dùng: dữ liệu trận mới, đổi HASH detail, phiếu mặc định, `toMatchView`, nhật ký                                         |
| `types/matches.types.ts` | Kiểu dữ liệu Redis, màn hình FE, lệnh, mã từ chối                                                                                               |
| `*.spec.ts`              | `matches.service.spec.ts` chạy cả 4 service trên Redis giả; spec khác kiểm hàm thuần                                                            |

## Dữ liệu sở hữu

Khóa đặt theo mẫu của hệ MMA (`Docs/core-cham-diem.md` mục 4.2), prefix `venue`. Không TTL; dọn bằng
`node scripts/scoring-venue-local.mjs reset`.

| Khóa                                       | Kiểu         | Nội dung                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `venue:slot:match`                         | STRING       | Id trận sàn đang chấm (một trận mỗi laptop)                                                                                                                                                                                                                                                    |
| `venue:seats:carry`                        | STRING JSON  | Ghế giám định còn phiên chờ trận mở kế (ghi khi rời sàn, xóa khi mở trận hoặc đổi giải)                                                                                                                                                                                                        |
| `venue:match:<id>:detail`                  | HASH         | `status` LIVE/ENDED, `current_round` (hiệp chấm điểm, tăng khi duyệt), `timer_round` (hiệp đồng hồ, tăng khi hết giờ), `max_round`, `has_ot`, `ot_round`, `judges` (JSON `[{judgeId, position, pin, name}]`); venue thêm `open_id`, `result` (JSON kết quả)                                    |
| `venue:match:<id>:R:<r>:timer`             | STRING JSON  | Đồng hồ hiệp r: `status`, `round`, `mainTimer`, `takedown`, `breakTimer {isRunning, durationSeconds, lastStartedAt, visible, frozenRemaining}` (JSON cũ thiếu `visible`, `frozenRemaining` đọc là `false`, `null`)                                                                             |
| `venue:match:<id>:medical`                 | STRING JSON  | `medicalRed`, `medicalBlue` (quỹ 180 giây mỗi góc, cả trận), `medicalBoth` (không `accumulated`; JSON cũ thiếu thì dựng mặc định)                                                                                                                                                              |
| `venue:match:<id>:audit`                   | LIST         | Nhật ký `{at, actor, pos, message}`, mới nhất ở đầu, giữ 40 dòng                                                                                                                                                                                                                               |
| `venue:match:<id>:R:<r>:J:<judgeId>:score` | HASH         | Phiếu một ghế một hiệp (`SCORE_DEFAULTS` của MMA): mỗi góc `red_`/`blue_` + `out_of_bound`, `minus_point`, `warning`, `plus_2point`, `takedown`, `striking`, `finishes`, `finish_type`, `technical_score`, `winning_score`; `submitted(_at)`, `approved(_at)` (cờ là chuỗi `"true"`/`"false"`) |
| `venue:match:<id>:score:live`              | HASH         | Điểm đã duyệt (`MATCH_SCORE_LIVE` của MMA): field = số hiệp, value JSON `{round, isPublic, confirmed, judges, skipped}`; mỗi ghế `{position, name, red_*/blue_* chép từ phiếu}`, ghế được duyệt thêm `approved_at`                                                                             |
| `venue:pin:<pin>`                          | HASH, 5 phút | `judgeId`; PIN dùng một lần (đọc xong là xoá)                                                                                                                                                                                                                                                  |
| `venue:pin-pending:<token>`                | HASH, 5 phút | `judgeId`, `pincode`, `position`, `socketId`, `requestedAt` (venue thêm)                                                                                                                                                                                                                       |
| `venue:judge-session:<judgeId>`            | HASH, 24 giờ | `judgeId`, `matchId`, `position`; token socket của giám định chính là judgeId                                                                                                                                                                                                                  |
| `venue:outbox`                             | LIST         | Lệnh chờ gửi writer, đầu hàng gửi trước: `open` (OpenMatchDto), `round` (SaveRoundDto), `finish` (FinishMatchDto), `abort` (AbortMatchDto); chỉ `OutboxService` bỏ lệnh khỏi đầu hàng                                                                                                          |
| `venue:outbox:error`                       | STRING       | Lý do writer từ chối lệnh đầu hàng (4xx), ví dụ `Kết quả trận 24 bị cloud từ chối (409 RESULT_ALREADY_RECORDED)`; còn khóa này thì hàng dừng                                                                                                                                                   |
| `venue:outbox:warning`                     | STRING       | Lệnh venue đã tự bỏ mà không dừng hàng (lệnh `abort` bị 409 `STALE_OPEN_ID`), ví dụ `Rời trận 285 không có tác dụng: trên cloud trận đang do lần mở khác giữ`; bàn bấm "Đã xem" thì xóa                                                                                                        |

Đồng hồ lưu mốc như MMA: `{durationSeconds, lastStartedAt (epoch ms, chỉ có khi chạy), accumulated}`; còn lại =
`durationSeconds − (accumulated + (now − lastStartedAt) / 1000)`. Redis chỉ ghi khi có lệnh hoặc hết giờ.
`toMatchView` (`matches.utils.ts`) ghép các khóa thành hình dạng `LiveState` của FE (`rem = durationSeconds −
accumulated`, `t0 = lastStartedAt` khi chạy) để màn hình không phải đổi.

## API

| Method | Path                              | Ai gọi                                             |
| ------ | --------------------------------- | -------------------------------------------------- |
| POST   | `/api/venue/matches/:id/open`     | FE bàn TTC (`x-desk-token`)                        |
| POST   | `/api/venue/matches/:id/leave`    | FE bàn TTC (`x-desk-token`): nút `LEAVE MAT`       |
| POST   | `/api/venue/event`                | FE bàn TTC (`x-desk-token`): `{eventId}`, Tải lịch |
| GET    | `/api/venue/outbox`               | FE bàn TTC, người kiểm (curl)                      |
| POST   | `/api/venue/outbox/retry`         | FE bàn TTC (`x-desk-token`), nút "Gửi lại"         |
| POST   | `/api/venue/outbox/warning/clear` | FE bàn TTC (`x-desk-token`), nút "Đã xem"          |
| POST   | `/api/venue/pins`                 | FE bàn TTC (`x-desk-token`): `{pin, judgeId}`      |
| WS     | `/socket.io` (origin venue)       | Mọi tab: `auth {role, token}`                      |

Socket: vai `desk` (bàn, Tablet) cần token bàn còn hạn; `judge` cần token = judgeId có phiên ghế; `pending` (máy giám
định đang nhập PIN) và `display` không cần (venue chỉ nghe 127.0.0.1). Sai thì server phát `auth_error {code}` rồi ngắt.
Server phát một sự kiện `state {state, serverNow, outbox {pending, error}}` khi tab nối vào và sau mỗi thay đổi (mở
trận, lệnh, hết giờ, ghép ghế, chấm điểm, máy giám định nối/ngắt).

Lệnh đồng hồ (tên giống MMA, chỉ vai `desk`, token kiểm lại mỗi lệnh; lệnh tới trước khi kiểm xong handshake thì
chờ kết quả kiểm). Payload luôn có đích `{matchId, round}` là trận và hiệp FE đang hiển thị; khác trận hoặc
`timer_round` hiện hành → `STALE_COMMAND`. Trả ack `{ok: true}` hoặc `{ok: false, code}`:

| Sự kiện              | Payload    | Nhận khi                                   |
| -------------------- | ---------- | ------------------------------------------ |
| `timer_start`        | —          | IDLE, PAUSED (đang chạy: bỏ qua)           |
| `timer_pause`        | —          | RUNNING (khác: bỏ qua)                     |
| `timer_reset`        | —          | IDLE, PAUSED; RUNNING → `CLOCK_RUNNING`    |
| `timer_set_duration` | `+seconds` | IDLE, PAUSED; 1–3600 giây                  |
| `timer_adjust`       | `+seconds` | IDLE, PAUSED, RUNNING; ±1–600 giây, khác 0 |

Mã lỗi: `NO_MATCH_OPEN`, `MATCH_ENDED`, `STALE_COMMAND`, `CLOCK_RUNNING`, `CLOCK_STOPPED` (hiệp đã hết giờ: lệnh đồng
hồ chính và `takedown_start` bị từ chối), `COMMAND_INVALID`, `DESK_TOKEN_INVALID`, `VENUE_ERROR`.

Đồng hồ phụ (tên giống MMA, vai `desk`; không có `takedown_resume`). Takedown, nghỉ theo hiệp: payload `{matchId, round}`,
khung và `STALE_COMMAND` như lệnh đồng hồ chính. Y tế theo trận: `{matchId, corner}`. Lệnh không đổi gì vẫn ack `{ok: true}`:

| Sự kiện                           | Payload thêm                       | Luật                                                                              |
| --------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------- |
| `takedown_start`                  | —                                  | Về 0 rồi đếm 20 giây, không dừng đồng hồ chính; hiệp STOPPED → `CLOCK_STOPPED`    |
| `takedown_stop`, `takedown_reset` | —                                  | Dừng giữ số đã chạy; đặt về 0 và đóng popup                                       |
| `break_start`                     | —                                  | Đếm lại 60 giây, hiện popup, xoá số đứng; đồng hồ chính RUNNING → `CLOCK_RUNNING` |
| `break_stop`, `break_close`       | —                                  | Dừng, popup giữ và số đứng ở `frozenRemaining`; chỉ ẩn popup (không dừng đếm)     |
| `break_adjust`                    | `seconds` nguyên, ≠ 0, \|s\| ≤ 600 | `durationSeconds = max(0, d + s)`, sai → `COMMAND_INVALID`                        |
| `medical_start`, `medical_stop`   | `corner` red \| blue \| both       | Chạy / dừng khối; start tạm dừng đồng hồ chính đang chạy, stop không chạy lại     |
| `medical_adjust`                  | `corner` red \| blue, `seconds`    | `durationSeconds = max(0, d + s)`; `both` hoặc giây sai → `COMMAND_INVALID`       |

Ghép ghế và phiếu điểm (tên sự kiện của MMA, luật chép từ `mma-be` `on-update-score.js`, `on-submit-pin.js`):

| Vai       | Sự kiện                         | Payload                                         | Ghi chú                                                                                                                                         |
| --------- | ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending` | `submit_pin`                    | `{pincode, position}` (1–3)                     | PIN sai / đã dùng / hết hạn → `PIN_INVALID`; được duyệt → máy nhận `pin_approved {judgeId, position}`, bị từ chối → `pin_rejected`              |
| `desk`    | `approve_judge`, `reject_judge` | `{pendingToken}`                                | Duyệt: ghế nhận judgeId (ghế đang có người → `SEAT_TAKEN`, gỡ người cũ trước), tạo phiên ghế và phiếu hiệp hiện hành                            |
| `desk`    | `remove_judge`                  | `{position}`                                    | Xoá phiên ghế, máy nhận `judge_removed`; phiếu đã chấm giữ nguyên                                                                               |
| `judge`   | `score_update`                  | `{matchId, round, <red_/blue_trường>: giá trị}` | Đúng một trường, giá trị tuyệt đối; `finish_type` KO/TKO/SUB/rỗng (venue đặt `finishes` 1/0, góc kia bỏ chọn); `finishes` 0/1 ghi thẳng như MMA |
| `judge`   | `score_submit`, `score_reopen`  | `{matchId, round}`                              | Nộp lần hai chỉ xác nhận lại; mở lại chỉ khi đã nộp, chưa duyệt                                                                                 |

`matchId` là trận màn giám định đang hiện, kiểm trong hàng ghi: khác trận đang chấm → `STALE_COMMAND` (sau `next_match`
phiên ghế đã chuyển trận mới, lệnh trễ của trận cũ không được ghi vào phiếu trận mới).

Giám định chỉ ghi phiếu của judgeId trong phiên socket (máy J2 không chạm được phiếu J1); `round` phải bằng
`current_round` (`ROUND_STALE`); phiếu đã nộp / đã duyệt không sửa (`SHEET_SUBMITTED` / `SHEET_APPROVED`); máy không
còn ngồi ghế → `JUDGE_NOT_SEATED`, phiên hết → `JUDGE_SESSION_INVALID`. Điểm tính sẵn theo `computeDerived` của MMA:
technical = plus_2point×2 + takedown + striking; chênh 0 / ≤10 / ≤20 / >20 → điểm thua 10 / 9 / 8 / 7; điểm thắng =
max(0, gốc − minus_point); ra biên ≥ 3 hoặc trừ điểm ≥ 2 → 0. Cảnh cáo tối đa 3, trường đếm khác tối đa 99 (`COUNTER_MAX`)
để điểm kỹ thuật gửi writer không vượt 999.

Hiệp và trận (vai `desk`, tên sự kiện và luật của MMA: `on-approve-round-score.js`, `on-edit-approved-score.js`,
`on-confirm-round.js`, `on-start-ot.js`, `on-reset-all.js`, `on-update-match-result.js`, `verdict.js`). Payload nào
cũng có `matchId` của trận màn hình đang hiện; khác trận đang chấm → `STALE_COMMAND` (hộp thoại mở từ trận cũ không
ghi sang trận mới):

| Sự kiện               | Payload                                                                     | Ghi chú                                                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `score_approve`       | `{round}`                                                                   | Duyệt cả hiệp đang chấm: ghế đã nộp (hoặc nộp rồi mở lại, venue nộp thay) được duyệt, ghế khác bị bỏ qua và máy nhận `score_round_skipped {round}`. Ghi `score:live`, `current_round` + 1, lệnh `round` |
| `score_edit`          | `{round, position, red_winning_score?, blue_winning_score?}` (0–999)        | Đổi điểm thắng của ghế đã duyệt; ghi phiếu, `score:live`, gửi lại lệnh `round` của hiệp                                                                                                                 |
| `confirm_round`       | `{round, confirmed}`                                                        | Bật / tắt hiện hiệp đã duyệt lên màn chiếu (`display` trên màn hình); trận đã kết thúc vẫn bật được                                                                                                     |
| `start_ot`            | `{force?}`                                                                  | Hiệp phụ `max_round + 1`, 60 giây, một lần; cần duyệt xong hiệp chính cuối. Chưa hòa → `OT_CONFIRM_REQUIRED {verdict, redVotes, blueVotes, drawVotes}`, gửi lại với `force: true`                       |
| `reset_all`           | —                                                                           | Về hiệp 1 đủ giờ, xoá phiếu, quỹ y tế đầy, bỏ hiệp phụ; giữ ghế, nhật ký. Đã duyệt hiệp nào → `ROUNDS_APPROVED`                                                                                         |
| `update_match_result` | `{win_corner, result_type?, finish_round?, finish_time?, win_method_desc?}` | Trận sang ENDED, mọi đồng hồ (chính, takedown, nghỉ, y tế) dừng, lệnh `finish`. Sau đó lệnh chấm, đồng hồ → `MATCH_ENDED`; bàn gọi `next_match` hoặc mở trận khác                                       |
| `next_match`          | — (chỉ `{matchId}`)                                                         | Trận hiện tại phải ENDED (`MATCH_NOT_ENDED`). Mở trận kế như `open`, chép ghế; ack `{ok: true, next: <id> \| null}`                                                                                     |

Mã lỗi thêm: `ROUND_NOT_CURRENT` (duyệt hiệp khác hiệp đang chấm), `ROUND_APPROVED`, `ROUND_NOT_APPROVED`,
`SEAT_NOT_APPROVED`, `NO_JUDGES`, `OT_ALREADY_USED`, `ROUNDS_NOT_APPROVED`, `ROUNDS_APPROVED`, `MATCH_NOT_ENDED` (`next_match`
khi trận hiện tại chưa có kết quả). Phán quyết hòa
(`matchVerdict`, như `tallyVerdict` của MMA): cộng điểm thắng đã duyệt của từng giám định, một góc thắng khi được quá
nửa số giám định.

## Phụ thuộc

- Feature `day-package` (`DayPackageStore`: gói ngày, con trỏ trận đang chấm), feature `desk` (kiểm token bàn).

## Luật nghiệp vụ chính

- Mở trận ghi `detail`, `R:1:timer`, `medical`, `audit`, `slot:match` và đúng một lệnh `open` (body đúng
  `OpenMatchDto` của writer) trong một MULTI; trận từng mở trên laptop thì xoá `score:live` và đồng hồ các hiệp cũ.
- Rời sàn (`leave`): chỉ khi trận trên sàn đang LIVE và chưa duyệt hiệp nào (`score:live` rỗng), không thì 409
  `NO_MATCH_OPEN`, `STALE_COMMAND` (không đúng trận trên sàn), `MATCH_ENDED`, `MATCH_HAS_APPROVED_ROUNDS`. Trong một
  MULTI xóa mọi khóa `venue:match:<id>:*` của trận (phiếu chưa duyệt, đồng hồ, y tế, nhật ký) và `slot:match`, ghi ghế còn phiên vào
  `venue:seats:carry`, xếp lệnh `abort`; competition trả trận về `SCHEDULED`.
- Chọn giải (`switchEvent`, `POST /event`): từ chối khi đang có lần tải khác (`EVENT_SWITCH_IN_PROGRESS`) hoặc còn trận
  LIVE (`ANOTHER_MATCH_OPEN`). Outbox còn lệnh hay đang dừng không chặn: lệnh tự mang đủ dữ liệu, gửi tiếp độc lập với
  lịch. Đổi sang giải khác thì bỏ ghế chờ và con trỏ sàn (trận đã xong trên sàn); tải lại cùng giải thì giữ ghế chờ.
- PIN và yêu cầu ghép của giải cũ: judgeId mang đầu `ju_T_<eventId>_` của giải lúc tạo; sau khi đổi giải, `submit_pin`
  với PIN cũ → `PIN_INVALID`, bàn duyệt yêu cầu cũ → `PENDING_NOT_FOUND`, và `readPending` ẩn yêu cầu đó khỏi bàn.
- Mở trận lấy ghế đi theo từ trận đã xong trên sàn hoặc từ `venue:seats:carry` (ghế hết phiên không đi theo); mở trận
  xóa `venue:seats:carry`.
- Mở lại đúng trận đang chấm → trả trạng thái cũ, không thêm lệnh. Đang chấm dở trận khác → 409 `ANOTHER_MATCH_OPEN`
  (trận đó đã ENDED thì được thay). Trận đã đấu (kể cả đã ghi kết quả trên laptop, SET `venue:match:ended`), BYE, chưa
  đủ hai góc → 409 `MATCH_NOT_OPENABLE`; không có trong gói → 404 `MATCH_NOT_IN_DAY_PACKAGE`.
- Trạng thái phát cho tab (`state`) cũng đọc trong hàng tuần tự: không xen giữa một lượt ghi, bản sau luôn mới hơn.
- Mọi lệnh ghi (mở trận, lệnh đồng hồ, hết giờ, chấm, duyệt) chạy tuần tự bằng một promise trong RAM (một process).
- Hết giờ do venue quyết: `setTimeout` tới mốc `lastStartedAt + (durationSeconds − accumulated) * 1000`, tới mốc thì
  kiểm lại trong hàng rồi ghi STOPPED + dòng "Hết giờ hiệp N". Khởi động lại: quá hạn thì chốt ngay, chưa thì hẹn tiếp.
  Redis lỗi lúc chốt thì thử lại mỗi `EXPIRY_RETRY_MS` tới khi ghi được. Kéo đồng hồ đang chạy về 0 bằng
  `timer_adjust` cũng là hết giờ.
- Đồng hồ và bảng điểm sang hiệp riêng như MMA: hết giờ hiệp chính chưa cuối → cùng MULTI dựng đồng hồ hiệp sau (giữ
  thời lượng, không đè nếu đã có) và đặt `timer_round`; hiệp chính cuối, hiệp phụ đứng STOPPED chờ bàn tạo hiệp phụ
  hay ghi kết quả. Bảng điểm (`current_round`) chỉ tăng khi bàn duyệt, nên đồng hồ hiệp 2 vẫn duyệt được hiệp 1.
- Hiệp đã có trong `score:live` thì không ai ghi phiếu hiệp đó nữa (`SHEET_APPROVED`); chỉ bàn sửa điểm thắng.
- Đồng hồ phụ (ném ngã, nghỉ giữa hiệp, y tế) theo luật MMA, hẹn giờ chung với đồng hồ chính: `deadlineOf` là mốc sớm
  nhất của đồng hồ chính (RUNNING), takedown, nghỉ (`lastStartedAt + durationSeconds`, `lastStartedAt` có thể ở tương
  lai). Hết 20 giây takedown → về 0; hết nghỉ → dừng và ẩn popup (đồng hồ chính vẫn IDLE); hết hiệp → takedown hiệp đó
  về 0. Y tế không hẹn giờ, không tự dừng khi hết quỹ.
- Nghỉ giữa hiệp tự chạy: hết hiệp chính chưa cuối → cùng MULTI với `SET R:(r+1)` (đã có thì ghi đè `breakTimer`) ghi
  `breakTimer {isRunning, lastStartedAt = mốc hết hiệp + AUTO_BREAK_DELAY_MS (5 giây), visible: true}`; lưu trong Redis
  nên khởi động lại giữa lúc chờ hay lúc nghỉ vẫn đúng giờ. FE chưa hiện popup khi `now < brk.t0`. `timer_start` tắt
  nghỉ của hiệp đó; `break_start` bị từ chối `CLOCK_RUNNING` khi đồng hồ chính đang chạy.
- Y tế đỏ/xanh: quỹ 180 giây cả trận, cộng dồn qua hiệp và hiệp phụ; `medicalBoth` mỗi lần bấm đếm lại 180 giây.
  `medical_start` tạm dừng đồng hồ chính đang chạy trong cùng MULTI, `medical_stop` không chạy lại.
- `update_match_result` dừng cả takedown, nghỉ (ẩn popup) và mọi khối y tế đang chạy; `start_ot` dọn nghỉ, takedown của
  hiệp trước, y tế giữ nguyên.
- `next_match` (bàn gọi sau khi kết quả được ghi): ghế có phiên còn hạn chép sang trận kế (phiên chỉ đổi `matchId`, giữ
  hạn cũ; ghế hết phiên không chép, phải ghép PIN lại), tạo phiếu hiệp 1 cho từng ghế; outbox có `finish` trận cũ rồi
  `open` trận kế (`openId = next-<matchId>-<ms>`). Trận kế = `SCHEDULED` đầu tiên đứng sau trong sàn, đủ hai góc (cùng
  bộ lọc `GET /matches/:id/next` và thẻ sàn); hết trận thì ack `{ok: true, next: null}`, sàn giữ trận cũ.
- Outbox gửi lên writer (`OUTBOX_SEND=on`, header `x-venue-key`): một vòng duy nhất, luôn gửi lệnh đầu hàng trước.
  Chạy khi venue khởi động (lệnh còn tồn) và sau mỗi `notify`. 2xx → `LPOP`, gửi lệnh kế. Mất mạng, quá 10 giây, 5xx,
  408, 429 → giữ lệnh, gửi lại sau 1, 2, 4, 8 rồi 15 giây (trong lúc chờ không gửi dồn theo thao tác trên bàn). 4xx
  khác → ghi `venue:outbox:error`, dừng hàng tới khi bàn bấm "Gửi lại" (`POST /outbox/retry`). Riêng lệnh `abort` bị
  409 `STALE_OPEN_ID` (trên cloud trận đang do lần mở khác giữ, ví dụ venue khác) thì bỏ lệnh, ghi
  `venue:outbox:warning` và gửi tiếp; bàn hiện cảnh báo tới khi bấm "Đã xem" (`POST /outbox/warning/clear`). Writer nhận lại cùng
  lệnh vô hại (open cùng openId, round ghi đè hiệp, finish y hệt), nên gửi lại khi không chắc lệnh đã tới là an toàn.
  Lệnh cloud từ chối hẳn (ví dụ trận đã có kết quả trên cloud) thì bỏ bằng `node scripts/scoring-venue-local.mjs
outbox skip` rồi bấm "Gửi lại".
