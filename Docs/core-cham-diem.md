# Core chấm điểm: tài liệu gốc

- **Vai trò:** tài liệu gốc cho lõi chấm điểm real-time (BE `mma-be` + FE `mma-scoring-system-fe`). Ghi lại tinh hoa: kiến trúc, nguồn sự thật, mô hình dữ liệu, sự kiện socket, đồng hồ, âm báo, đồng bộ venue → prod, và các nguyên tắc không được phá.
- **Mốc code:** BE nhánh `feat/update-score-judge` @ `8626128`; FE nhánh `fix/anhpd` @ `2eed9b2` (25/11/2026).
- **Mức bằng chứng:** đọc code, dẫn `file:dòng`. **Chưa chạy thử** trong đợt viết tài liệu này. Mục ghi `[SUY LUẬN]` là rút ra từ code, chưa quan sát khi chạy.
- **Đường dẫn:** không có tiền tố là BE (`mma-be/`); tiền tố `FE:` là `mma-scoring-system-fe/`.
- **Quy tắc cập nhật (bắt buộc, xem `AGENTS.md`):** mọi thay đổi tính năng chấm điểm (socket, đồng hồ, điểm, âm báo, lưu trữ Redis/Mongo/SQL, result-sync, archive) phải cập nhật tài liệu này trong cùng đợt, ghi một dòng ở mục 14 "Lịch sử cập nhật". Số dòng code có thể trôi; tên symbol là mốc chính.
- **Không có lịch sử git:** `docs/`, `plans/` và `AGENTS.md` nằm trong `.gitignore` (`.gitignore:149,171,173`). Mục 14 là bản ghi thay đổi duy nhất, phải ghi đủ ngày, mốc BE / FE và mức bằng chứng.

---

## 1. Tech stack của lõi chấm điểm

| Lớp                     | Công nghệ (phiên bản cài thực)                                                                                                                                                                                                                        | Vai trò                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Runtime BE              | Node 22 (`node:22-bookworm-slim`)                                                                                                                                                                                                                     |                                                                                                                       |
| Framework BE            | Sails 1.5.18 (actions2) + `sails-hook-sockets` 3.0.2                                                                                                                                                                                                  | HTTP + `sails.io`, helper socket `sails.helpers.socket.*`                                                             |
| Realtime                | Socket.IO 4.8.1 + `@socket.io/redis-adapter` 8.3 (`config/bootstrap.js:54`)                                                                                                                                                                           | Room theo trận / sàn / vai. Adapter cho phát xuyên process, nhưng khoá và tick vẫn chỉ đúng trong một process (mục 3) |
| State trận đang diễn ra | Redis (`redis/redis-stack-server`, AOF bật), client `redis` 5.9 qua `api/services/Redis/*`; `ioredis` 5.x (`config/redis.js`) dùng cho `SCAN` khi khôi phục tick (`timer-tick.js:304`) và làm nền kết nối BullMQ (`api/services/queue/connection.js`) | Nguồn sự thật của đồng hồ, phiếu điểm, điểm đã duyệt, sàn đang ở trận nào                                             |
| Dữ liệu nghiệp vụ bền   | MySQL qua Prisma 6.19 (`prisma/mysql/schema.prisma`)                                                                                                                                                                                                  | Kết quả trận (`matches`), phân công (`match_assignments`), roster (`event_referees`)                                  |
| Lưu trữ / đối soát      | MongoDB qua Waterline (`MatchScoreArchive`, `AuditLog`)                                                                                                                                                                                               | Archive điểm chi tiết (prod), audit lỗi đồng bộ ghế. Prisma Mongo **không** có model chấm điểm                        |
| Job nền                 | node-cron trong `app-worker.js`: `ResultSync` (8 giây), `FightingReconcile` (5 phút). BullMQ có 7 queue nhưng **không queue nào** cho chấm điểm                                                                                                       | Đẩy kết quả venue → prod, nhả trận `FIGHTING` mồ côi                                                                  |
| FE                      | Next.js 15.5.9 (App Router) + React 19.1.2 + `socket.io-client` 4.8.3                                                                                                                                                                                 | Không có thư viện state; `useState`/`useRef` trong hook, chia sẻ qua `ScoringSocketContext`                           |
| Âm báo                  | Web Audio API (`AudioContext` + `AudioBuffer`), `FE: src/hooks/useMatchSounds.ts`                                                                                                                                                                     | Chuông bắt đầu / hết hiệp, 10 giây cuối, hết 20 giây takedown                                                         |

Lệch tài liệu: `docs/AIC/index.json` ghi `socket.io-redis`; code dùng `@socket.io/redis-adapter`. AIC là file sinh tự động, sửa bằng generator, không sửa tay.

---

## 2. Kiến trúc tổng thể

```mermaid
flowchart LR
  subgraph Devices["Thiết bị tại sàn (LAN)"]
    GD["Máy giám định x3<br/>/judge-scoreboard<br/>useJudgeSocket"]
    TTT["Bàn TTT<br/>/score-system<br/>ControlPanel"]
    TAB["Tablet bấm giờ<br/>/tablet-time-control"]
    HJ["/head-judge"]
    SC["Màn chiếu<br/>display-scoreboard1..4"]
    PIN["/paring-score<br/>namespace /pending"]
  end
  subgraph Venue["Venue: một process be-app (app.js)"]
    IO["Socket.IO /<br/>handler + khoá RAM<br/>TimerTick setTimeout"]
    R[("Redis<br/>state trận")]
    SQL[("MySQL venue<br/>matches, match_assignments")]
    W["be-worker (app-worker.js)<br/>cron ResultSync 8s"]
  end
  subgraph Prod["Prod"]
    PAPI["POST /sync/match-result<br/>POST /sync/match-archive"]
    PSQL[("MySQL prod")]
    PMG[("Mongo prod<br/>match_score_archives, audit_logs")]
  end
  GD & TTT & TAB & HJ & SC <--> IO
  PIN --> IO
  IO <--> R
  IO --> SQL
  W --> SQL
  W -->|kết quả + seats| PAPI
  IO -.->|cuối ngày, tay: push-score-archive| PAPI
  PAPI --> PSQL
  PAPI --> PMG
```

|                                                                      | `app.js` (be-app)     | `app-worker.js` (be-worker) |
| -------------------------------------------------------------------- | --------------------- | --------------------------- |
| Socket, handler chấm, `TimerTick`, khoá `withSlotLock`, tự nộp phiếu | Có, toàn bộ trong RAM | Không (`sockets:false`)     |
| Cron `ResultSync`, `FightingReconcile`                               | Không                 | Có                          |
| Chia sẻ state                                                        | Redis + MySQL         | Redis + MySQL               |

---

## 3. Nguyên tắc nền (mindset chuẩn)

Đây là phần quan trọng nhất của tài liệu. Mọi thay đổi chấm điểm phải giữ được các nguyên tắc này, hoặc ghi rõ lý do phá và cập nhật mục này.

### 3.1 Nguồn sự thật

1. **BE giữ sự thật, FE chỉ là bản sao.** Đồng hồ, điểm, trạng thái hiệp nằm ở Redis do BE ghi. FE không tự quyết "hết giờ", "hết hiệp", "đã duyệt"; mọi nút đọc trạng thái do server đẩy xuống, không có cập nhật lạc quan ở bàn TTT.
2. **`SLOT_MATCH` là sự thật "sàn đang ở trận nào"** (`mma:scope:<sk>:slot:<slotId>:match`). Handler quan trọng phải đối chiếu `SLOT_MATCH`, không tin `socket.data.matchId` lấy từ handshake. Đã đối chiếu: `submit_pin`, `approve_judge`, `remove_judge`, `confirm_referee_name`, `set_match_referee`, `score_approve`, `start_ot` (thiếu `SLOT_MATCH` thì rơi về `socket.data`), `end_match`, HTTP `create-pin`. Chưa đối chiếu: mọi handler timer (kể cả `reset_all`), `update_match_result`, `confirm_round`, `score_edit`, `get_score_live`, `reject_judge`, `get_referee_roster`; xem rủi ro B6.
3. **Hai kho, hai vai.** Redis giữ điểm chi tiết và đồng hồ (nhanh, có TTL). MySQL giữ kết quả cuối và phân công (bền, có transaction). Mongo prod giữ archive để đối soát. **MySQL không có bảng điểm giám định**; điểm chi tiết chỉ sống ở Redis cho tới khi được archive.
4. **Ghế bền hơn máy, người gắn theo trận.** `judgeId` là mã ghế `ju_<T/P>_<eventId>_<hex ngẫu nhiên>`, sinh khi tạo PIN (`api/controllers/judge/create-pin.js:7-13`), gắn với vị trí J1–J3 trong `detail.judges` lúc TTT duyệt, sống suốt ca sàn; thay máy (REJOIN / TAKEOVER) dùng lại mã ghế cũ nên phiếu điểm liền mạch. `referee_id` là người ngồi ghế, gắn theo từng trận, được đóng dấu vào `score:live` lúc TTT duyệt hiệp và bất biến khi duyệt lại (báo cáo mẹ §7.2.3).

### 3.2 Đồng hồ

5. **Đồng hồ là mốc thời gian, không phải bộ đếm.** Khối `mainTimer`, `takedown`, `medicalRed/Blue` lưu `durationSeconds`, `lastStartedAt` (epoch ms), `accumulated`; còn lại = `duration - (accumulated + (now - lastStartedAt)/1000)`. `breakTimer` và `medicalBoth` không có `accumulated`: mỗi lần start đếm lại từ `durationSeconds` (`calcRemainingSimple`). Nhờ vậy F5, tab ẩn, nối lại hay restart BE đều tính đúng mà không cần đếm lại.
6. **Server không phát nhịp từng giây.** Main, break, takedown đang chạy mỗi cái có đúng một `setTimeout` hẹn tới lúc hết giờ. **Medical không có tick ở BE**: BE chỉ lưu mốc, hết 180 giây do FE tự tính. Mọi lệnh đồng hồ **có hiệu lực** đều phát một snapshot `timer_sync` đầy đủ (main, break, takedown, medical, `serverNow`); FE ghi đè nguyên snapshot (ghi sau thắng, idempotent). Lệnh không đổi được trạng thái (start khi đã RUNNING, stop khi không RUNNING...) thì không phát gì; `break_close` chỉ phát `break_close`.
7. **FE đếm cục bộ bằng `requestAnimationFrame`**, bù lệch bằng `clockOffset = serverNow - Date.now()` đo lại ở mỗi `timer_sync`. RAF chỉ được tính số, không được đổi trạng thái hay mở/đóng popup.
8. **Âm báo và cue không dựa vào việc một frame rơi đúng khoảng giá trị.** Chuông hết hiệp và hết 20 giây takedown so với deadline tuyệt đối (epoch ms) ghi mỗi frame; mốc 10 giây bắt lúc `displaySecs` cắt qua ngưỡng `10 + CUE_LEAD_SECS`, không so bằng.

### 3.3 Đồng thời và chống trùng

9. **Khoá đúng đơn vị tranh chấp, không lồng khoá:** theo sàn (`slotLockKey`) cho danh sách ghế; theo trận (`scoring:<matchId>`) cho phiếu điểm; theo (trận, hiệp) (`withRoundLock`) cho callback hết giờ. `withSlotLock` không vào lại được: gọi lồng là treo.
10. **Lệnh rõ nghĩa và idempotent.** `start` / `stop` / `reset` riêng, không toggle; BE bỏ qua `timer_start` khi đã RUNNING. Giám định gửi **giá trị tuyệt đối** của một trường điểm, không gửi delta, nên lặp hay mất gói không làm lệch tổng.
11. **Nhận đúng một lần bằng thao tác nguyên tử:** duyệt PIN chỉ xử lý khi `DEL pin-pending` trả 1; nộp phiếu đã nộp thì chỉ xác nhận lại cho máy gửi, không phát lại TTT; `end_match` có `matchId` thì BE bỏ qua lệnh đã STALE (chỉ TTTTC). Hiện FE chỉ gửi `matchId` từ `ControlPanel` nhánh TTTTC và popup W.O; tablet (`TabletTimeControlPanel.tsx:503`) và nhánh PRO không gửi nên không được bảo vệ STALE.
12. **Chống lặp theo danh tính sự kiện (matchId + round), không theo cửa sổ thời gian.** Cửa sổ thời gian chỉ che được lặp sát nhau (bài học chuông hết giờ, mục 8).
13. **Tác dụng ra thế giới thật (âm thanh, ghi prod) phải có đúng một chủ thể thực hiện.** State có thể nhân bản trên N màn hình; âm thanh thì không.

### 3.4 Ghi dữ liệu và đồng bộ

14. **Chuẩn bị trước, tiêu thụ sau.** `end_match` peek hàng chờ, chuẩn bị trận kế (SQL + Redis) rồi mới `LPOP`, để lỗi khởi tạo không nuốt mất trận.
15. **SQL trước Redis cho dữ liệu ghế** (`confirm_referee_name`, `set_match_referee`): lỗi SQL thì Redis không đổi; gửi lại vẫn khớp vì ghi SQL idempotent.
16. **Hàng đợi đồng bộ = cờ trong MySQL** (`matches.dev_synced_at IS NULL`). Chỉ đánh dấu khi prod xác nhận, kèm guard chống lost-update; prod ghi idempotent theo `matchId`; lỗi một trận không làm hỏng lô.
17. **Phụ trợ không được chặn luồng chấm.** `markMatchFighting`, mở cửa sổ khoá chấm, đọc phân công (timeout 2 giây) đều bọc try/catch và chỉ log. **Audit thì chưa:** `AuditService.log` không try/catch và handler timer gọi nó trước khi đăng ký tick (rủi ro B10). Code mới phải bọc audit hoặc gọi nó sau bước chính.
18. **Venue chạy đúng một process BE socket.** Khoá, tick và registry socket giám định nằm trong RAM (`api/services/Scoring/judge-socket-registry.js:3-4`). Muốn nhiều process phải đổi sang khoá Redis và `fetchSockets()`.
19. **Dung sai với người dùng, không dung sai với hỏng hệ thống** (báo cáo mẹ §7.1): người bấm sai thì cảnh báo, vẫn lưu; mất dữ liệu, treo im lặng, lệch DB thì không được phép.

---

## 4. Lưu trữ

### 4.1 Vòng đời một phiếu điểm

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Nhap: init scorecard (mặc định 10-10)
  Nhap --> Nhap: score_update (giá trị tuyệt đối)
  Nhap --> DaNop: score_submit / tự nộp sau lockAt + 0.5s
  DaNop --> Nhap: score_reopen (trước duyệt, trước lockAt)
  DaNop --> DaDuyet: TTT score_approve
  Nhap --> BoQua: score_approve khi ghế chưa nộp (skipped)
  DaDuyet --> DaDuyet: score_edit (chỉ winning_score)
  DaDuyet --> Archive: cuối ngày push-score-archive -> Mongo prod
```

Kết quả trận đi đường khác: TTT chọn `win_corner` → `update_match_result` → MySQL `matches` → `ResultSync` → MySQL prod. BE **không** tự tính người thắng từ điểm; `computeMatchVerdict` (`api/services/Scoring/verdict.js:78`) chỉ dùng để quyết "hoà → OT" (đa số tuyệt đối theo tổng `winning_score`).

### 4.2 Redis (prefix `mma`, định nghĩa `api/config/constants/redis.js`)

| Key                                                                 | Kiểu, TTL                             | Nội dung                                                                                                                                                                                                |
| ------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scope:<sk>:slot:<slotId>:match`                                    | STRING, 30 ngày                       | Trận đang chấm của sàn (**nguồn sự thật**). `sk = "<FORMAT>:<eventId>"`                                                                                                                                 |
| `scope:<sk>:slot:<slotId>:queue` / `:judges` / `:started` / `:meta` | LIST / SET / STRING / HASH, 30 ngày   | Hàng chờ trận, mã ghế của sàn, cờ sàn đã chạy, meta sàn                                                                                                                                                 |
| `match:<id>:detail`                                                 | HASH, 30 ngày                         | `status` (LIVE/ENDED), `current_round` (hiệp chấm), `timer_round` (hiệp đồng hồ), `max_round`, `has_ot`, `ot_round`, `judges` (JSON ghế + danh tính), `scoring_lock_round/at`, `scoring_auto_submit_at` |
| `match:<id>:R:<r>:timer`                                            | STRING JSON, 1 ngày                   | `roundState`: main + takedown + break (mục 6)                                                                                                                                                           |
| `match:<id>:medical`                                                | STRING JSON, 1 ngày                   | Medical đỏ / xanh / both, xuyên suốt trận                                                                                                                                                               |
| `match:<id>:R:<r>:J:<judgeId>:score`                                | HASH, 1 ngày                          | Phiếu thô một ghế một hiệp: các trường điểm, `technical_score`, `winning_score`, `finishes`, `submitted(_at)`, `approved(_at)`. Cờ là chuỗi `"true"/"false"`                                            |
| `match:<id>:score:live`                                             | HASH (field = số hiệp), **không TTL** | **Điểm đã TTT duyệt** + danh tính người chấm + `confirmed`. Nguồn của verdict, phiếu tổng hợp, archive                                                                                                  |
| `match:<id>:audit`                                                  | LIST, 7 ngày trượt                    | Audit chấm điểm (không vào Mongo)                                                                                                                                                                       |
| `judge-session:<judgeId>`                                           | HASH, 30 ngày                         | Phiên ghế giám định. `sessionId` của giám định chính là `judgeId`                                                                                                                                       |
| `pin:<pin>` / `pin-pending:<token>`                                 | HASH, 5 phút / 300 giây               | PIN dùng một lần; yêu cầu chờ TTT duyệt                                                                                                                                                                 |
| `referee-roster:TTTTC:<eventId>`                                    | STRING, 30 ngày                       | Roster cho ô chọn tên; xoá khi BTC sửa roster                                                                                                                                                           |

Không dùng `MULTI`/Lua cho thao tác chấm; nhất quán dựa vào khoá RAM `scoring:<matchId>`.

### 4.3 Mongo

| Collection                                                 | Ghi khi nào                                                                        | Ghi chú                                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `match_score_archives` (`api/models/MatchScoreArchive.js`) | Chỉ ở prod, khi venue đẩy tay cuối ngày (`push-score-archive`)                     | Upsert theo `match_id`; 4 khối `match_detail`, `score_live`, `judge_scorecards`, `audit_logs`; khối rỗng không đè khối có dữ liệu |
| `audit_logs` (`api/models/AuditLog.js`)                    | Chỉ khi prod nhận ghế lỗi (`ASSIGNMENT_SYNC_FAILED`) qua `AuditService.logToMongo` | Audit chấm điểm thường **không** vào Mongo (`_persistToMongo` đang comment)                                                       |

**Không có log từng cú bấm điểm.** `on-update-score.js` không ghi audit. Dấu vết sửa duy nhất: `SUBMIT_REOPENED` (giữ phiếu cũ) và `SCORE_REVISED` (không kèm giá trị cũ/mới).

### 4.4 MySQL

| Bảng                 | Trường liên quan                                                                                                                                                                        | Hàm ghi                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `matches`            | `status` (SCHEDULED/FIGHTING/FINISHED), `win_corner`, `result_type`, `win_method_desc`, `finish_time`, `finish_round`, `lifecycle_guard`, `dev_synced_at`, `referee_id` (mirror TT đài) | `markMatchFighting`, `applyMatchResult`, `releaseMatchToScheduled` (`api/services/MMA/match-service.js`) |
| `match_participants` | người thắng đi tiếp                                                                                                                                                                     | `promoteWinnerToNext` (trong `applyMatchResult`)                                                         |
| `match_assignments`  | ghế J1–J3, TT đài, Trưởng sàn, Checkvar; `source` gồm `desk`                                                                                                                            | `writeDeskSeat` (đổi tại bàn); prod nhận qua `syncMatchSeatsFromVenue`                                   |
| `event_referees`     | `referee_snapshot` (nguồn tên cho bàn chấm)                                                                                                                                             | chỉ đọc trong lõi chấm                                                                                   |

`applyMatchResult` chạy trong một `$transaction`: cập nhật kết quả, `lifecycle_guard='PROTECTED'`, `dev_synced_at=NULL` (đưa vào hàng đợi sync), đẩy nhánh đấu (`_progressBracketFromResult` → `promoteWinnerToNext`). Sau transaction chỉ còn best-effort chốt dự đoán (`finishPickByMatchResult`, lỗi chỉ log). `HSET detail.status=ENDED` do handler `on-update-match-result.js` làm sau khi `applyMatchResult` trả về, không nằm trong `applyMatchResult`.

---

## 5. Socket: xác thực, room, sự kiện

### 5.1 Ba kết nối

| Kết nối                                               | FE                                                                                                                | Xác thực BE (`config/bootstrap.js:80-179`)                                              |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Ghép PIN, namespace `/pending`                        | `FE: src/hooks/usePendingPinSocket.ts`                                                                            | Không xác thực; chỉ nhận `submit_pin`                                                   |
| Bàn TTT, tablet, head-judge, màn chiếu, namespace `/` | `FE: src/hooks/useScoringSocket.ts:879` (`query {sessionId, matchId, format, scopeId, slotId}`, reconnect 10 lần) | `sessionId` là session referee; `matchId/format/scopeId/slotId` **lấy từ query client** |
| Máy giám định, namespace `/`                          | `FE: src/hooks/useJudgeSocket.ts:180` (`query {sessionId}`, chỉ websocket, reconnect vô hạn)                      | `sessionId = judgeId` → đọc `judge-session`, gán `socket.data` từ session               |

FE không emit lệnh join; BE tự join room theo handshake. Đổi trận ở bàn TTT = đổi `matchId` → effect socket (`[sessionId, matchId]`) đóng socket cũ, mở socket mới, BE phát lại bộ sync. Máy giám định TTTTC không nối lại: BE dời room và `socket.data.matchId` của mọi socket sống của ghế trong `on-end-match.js`.

### 5.2 Room (`api/config/constants/server.js:179-190`)

| Room                       | Ai join                             | Nhận gì                                                                                                                                                        |
| -------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `match:<id>`               | giám định, TTT, màn chiếu           | `timer_sync`, `round_ended`, `break_*`, `scoring_window`, `round_confirmed`                                                                                    |
| `match:<id>:referee`       | TTT và các màn dùng session referee | `score_update` live, `score_submitted`, `score_live_sync`, `score_approved`, `log_audit`, `judge_*`                                                            |
| `scope:<sk>:referee`       | TTT                                 | `pin_approval_request`, `pin_pending_cancelled`                                                                                                                |
| `scope:<sk>:slot:<slotId>` | giám định, TTT                      | `match_changed`, `match_state_sync` (cả khi đổi tên ghế / TT đài), `slot_ended`, `match_result_updated`, `break_close` (force), `timer_sync` khi đổi trận / OT |

### 5.3 Sự kiện lõi

**Giám định → server**

| Event                  | Payload                | Luật chính                                                                                          | Ghi                                                                                |
| ---------------------- | ---------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `score_update`         | `{<field>: số, round}` | Khoá trận; `round` phải bằng `current_round`; từ chối nếu đã nộp / đã duyệt / quá `scoring_lock_at` | `HSET` phiếu + trường tính sẵn; phát `score_update` về máy và `match:<id>:referee` |
| `score_submit`         | `{round}`              | Khoá trận; đã nộp thì chỉ xác nhận lại                                                              | `submitted=true`; phát `score_submitted`                                           |
| `score_reopen`         | `{round}`              | Trước duyệt, trước `lockAt`                                                                         | `submitted=false`; audit kèm phiếu cũ                                              |
| `confirm_referee_name` | `{matchId, refereeId}` | Khoá sàn; SQL trước Redis; chặn khi có phiếu chờ duyệt, chặn khi trận `FINISHED`                    | `match_assignments` (`desk`) rồi `detail.judges`                                   |

Trường điểm TTTTC: `out_of_bound`, `minus_point`, `plus_2point`, `takedown`, `striking`, `finishes`, `warning` (≤ 3) cho mỗi góc. Công thức (`api/helpers/socket/on-update-score.js:43-79`): `technical = plus_2point*2 + takedown + striking`; góc thua 10/9/8/7 theo chênh technical 0 / ≤10 / ≤20 / >20; `winning = max(0, base - minus_point)`; `out_of_bound ≥ 3` hoặc `minus_point ≥ 2` thì `winning = 0`.

**TTT → server**

| Nhóm    | Event                                                                                                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ghế     | `approve_judge`, `reject_judge`, `remove_judge` (phân mức rủi ro, cần `confirmLevel`)                                                                                                                               |
| Điểm    | `score_approve {round}`, `score_edit`, `confirm_round`, `get_score_live`                                                                                                                                            |
| Đồng hồ | `timer_start/stop/adjust/set_duration/reset`, `break_start/stop/close` (BE còn nhận `break_adjust` nhưng FE chưa có hằng lẫn nút gọi), `takedown_start/stop/resume/reset`, `medical_start/stop/adjust`, `reset_all` |
| Trận    | `start_ot`, `update_match_result`, `end_match {format, scopeId, slotId, matchId?}`, `set_match_referee`, `get_referee_roster`                                                                                       |

**Server → client:** `match_state_sync` (toàn bộ `detail`), `timer_sync`, `score_live_sync`, `score_submitted`, `score_approved`, `score_round_skipped`, `score_reopen_result`, `round_ended`, `round_confirmed`, `break_ended`, `break_close`, `scoring_window {round, serverNow, lockAt, autoSubmitAt}`, `match_changed`, `slot_ended`, `match_result_updated`, `ot_confirm_required`, `referee_roster`, `referee_name_result`, `match_referee_result`, `pin_*`, `judge_approval_confirmed`, `judge_connected/disconnected/duplicate_device/replaced/removed`, `log_audit`, `server_error`.

Bảng đủ payload, room và `file:dòng` từng handler: xem nguồn nghiên cứu ở mục 13. Hằng tên event: BE `api/config/constants/server.js:196-296`, FE `src/constants/socket.ts`.

### 5.4 Khôi phục khi nối lại

| Ai                                       | BE phát lại khi `connect`                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TTT / màn chiếu (`referee-connected.js`) | `match_state_sync`, `timer_sync` riêng cho socket mới, `score_live_sync`, `score_submitted` của mọi phiếu đã nộp ở `current_round`. **Không lọc phiếu đã duyệt** (`referee-connected.js:221`): ở hiệp cuối / OT, duyệt xong `current_round` giữ nguyên nên phiếu đã duyệt vẫn được phát lại. Khác `on-get-score-live.js`, có lọc `approved` |
| Giám định (`judge-connected.js`)         | `match_state_sync`, `score_update` (phiếu hiện tại), `scoring_window` còn hạn                                                                                                                                                                                                                                                               |
| Phiếu nháp cho head-judge / SC4          | Không tự phát; FE phải gửi `get_score_live`                                                                                                                                                                                                                                                                                                 |
| BE restart                               | `restoreAllTicks` quét `match:*:R:*:timer`, chạy tiếp main / break / takedown hoặc kích hết giờ ngay (bỏ qua break / takedown mồ côi của hiệp cũ). Lịch break tự động 5 giây (chỉ RAM) bị mất. `restoreAutoSubmits` hẹn lại tự nộp, bỏ mốc cũ hơn 10 phút                                                                                   |

---

## 6. Đồng hồ (trọng tâm)

### 6.1 Ai tính gì

|                    | BE                                                                                                                                       | FE                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Giữ trạng thái     | Redis `roundState`: `status` IDLE / RUNNING / PAUSED / STOPPED + mốc thời gian                                                           | Không                                                                                   |
| Đếm                | Không đếm; main, break, takedown mỗi cái một `setTimeout` khi đang chạy (`api/services/Scoring/timer-tick.js:62`); medical không có tick | RAF mỗi frame (`FE: useScoringSocket.ts:779-820`), công thức `calcRemaining`            |
| Quyết định hết giờ | `_onRoundTimeUp` (`api/services/Scoring/timer-callbacks.js:161`), trong `withRoundLock`                                                  | Không; chỉ thấy `timer_sync` mới                                                        |
| Bù lệch            | Mọi `timer_sync` kèm `serverNow`                                                                                                         | `offset = serverNow - Date.now()`, đo lại mỗi `timer_sync` (`:1048`); không trừ nửa RTT |
| Ghép payload       | `buildTimerSync` (`timer-service.js:716`): main + takedown + break + medical red/blue/both + `serverNow` + `stepSeconds`                 | Ghi đè nguyên snapshot; không gộp, không debounce lệnh                                  |

Hai bộ đếm hiệp độc lập: `timer_round` (hiệp đồng hồ, tăng khi hết giờ) và `current_round` (hiệp chấm, tăng khi TTT duyệt). Không nhập nhằng hai giá trị này khi sửa code.

### 6.2 Thời lượng mặc định

| Đồng hồ          | Mặc định                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Nguồn                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Hiệp chính       | `resolveRoundDurationSeconds` (`timer-service.js:62-79`) theo thứ tự: (1) lứa tuổi `age_max` 1..18 → `AGE_ROUND_DURATION_SECONDS` 180 giây, kể cả chung kết; (2) chung kết loại trực tiếp O18 → `FINAL_ROUND_DURATION_SECONDS` 300 giây (T12-FINAL-5MIN); (3) còn lại theo `discipline_type` → `ROUND_DURATION`: PRO `MMA_5MIN_3R` 300 giây × 3 hiệp; DUO / STRIKING / GROUND FIGHT `MMA_3MIN_2R` 180 giây × 2 hiệp; GAUNTLET `MMA_2MIN_2R` cũng 180 giây × 2 hiệp (tên key ghi 2 phút nhưng giá trị là 180); không khớp `ruleSet` nào thì 180. Trận không có category (PRO) không vào nhánh (1), (2). TTT gõ tay khi IDLE/PAUSED thắng ở hiệp đó; hiệp kế tạo lúc hết giờ kế thừa thời lượng hiệp trước. `score_approve` chỉ dựng hiệp kế theo mặc định khi hiệp kế **chưa có** (`RedisService.setNX`, sửa 25/11, xem B1) | `api/config/constants/server.js:135-172`                                     |
| OT               | 60 giây (mặc định, đổi bằng env `OT_ROUND_DURATION_SECONDS`); không đi qua `resolveRoundDurationSeconds` nên không đổi theo lứa tuổi hay chung kết                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `TIMER.OT_ROUND_DURATION_SECONDS` (`server.js:175`), dùng ở `on-start-ot.js` |
| Takedown         | 20 giây; `takedown_start` luôn đặt `accumulated=0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `TAKEDOWN_DEFAULT_SECONDS`                                                   |
| Break            | 60 giây; tự chạy sau 5 giây khi hết hiệp không phải hiệp cuối (`AUTO_BREAK_DELAY_MS`, chỉ RAM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `BREAK_DEFAULT_SECONDS`                                                      |
| Medical          | 180 giây mỗi góc, xuyên suốt trận; start thì tự PAUSE main                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `applyMedicalStart`                                                          |
| Cửa sổ khoá chấm | Chỉ TTTTC. `lockAt` = lúc BE xử lý hết giờ + 10 giây, `autoSubmitAt` = `lockAt` + 0.5 giây rồi BE tự nộp ghế chưa nộp. Bỏ qua nếu hiệp vừa hết không phải `current_round` hoặc đã duyệt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `SCORING_REVIEW_MS`, `SCORING_AUTO_SUBMIT_GRACE_MS`, `scoring-window.js`     |

### 6.3 Máy trạng thái

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> RUNNING: timer_start
  RUNNING --> PAUSED: timer_stop
  PAUSED --> RUNNING: timer_start
  PAUSED --> IDLE: timer_reset
  IDLE --> IDLE: timer_reset, timer_adjust, timer_set_duration
  PAUSED --> PAUSED: timer_adjust, timer_set_duration
  RUNNING --> RUNNING: timer_adjust (chạy lại tick)
  RUNNING --> STOPPED: hết giờ (setTimeout) hoặc timer_adjust về 0
  RUNNING --> PAUSED: medical_start (main tự PAUSE, medical_stop không tự chạy lại)
  STOPPED --> [*]: hiệp cũ giữ STOPPED
```

`STOPPED` chỉ đến từ hết giờ: tick nổ, hoặc TTT bấm `timer_adjust` kéo về 0 khi đang RUNNING (gọi thẳng `onRoundTimeUp`, `api/helpers/socket/timer/on-timer-adjust.js:39-47`). Không có lệnh nào đặt `STOPPED` trực tiếp. Hiệp cũ giữ nguyên `STOPPED`; nếu là hiệp giữa, `_onRoundTimeUp` tạo `roundState` hiệp kế (IDLE) ở key mới, kế thừa thời lượng hiệp trước, và tăng `timer_round`. `timer_adjust` không giới hạn trạng thái (kể cả STOPPED; RUNNING thì chạy lại tick). `timer_set_duration` và `timer_reset` chỉ nhận khi IDLE hoặc PAUSED.

### 6.4 Luồng hết hiệp

```mermaid
sequenceDiagram
  participant TTT as ControlPanel / Tablet
  participant BE as BE (Redis + setTimeout)
  participant ALL as Mọi màn trong match:id
  participant GD as Máy giám định
  TTT->>BE: timer_start {round}
  BE->>BE: lastStartedAt=now, SET timer, TimerTick.start(remainingMs)
  BE-->>ALL: timer_sync {status:RUNNING, mainTimer, serverNow, ...}
  Note over ALL: RAF đếm từ snapshot, bù offset
  BE->>BE: _onRoundTimeUp (withRoundLock): STOPPED, dọn takedown
  BE-->>ALL: round_ended + timer_sync (hiệp kế IDLE / hiệp cuối STOPPED)
  BE-->>GD: scoring_window {lockAt = now+10s, autoSubmitAt}
  Note over TTT: useTimerCues: rời RUNNING và đã chạm deadline -> chuông hết hiệp
  BE->>BE: sau 5s: startBreakForRound
  BE-->>ALL: timer_sync (breakTimer.isRunning, status vẫn IDLE)
  BE->>BE: tới autoSubmitAt: runAutoSubmit ghế chưa nộp
```

### 6.5 Quy tắc FE cần giữ

- Popup break chỉ đổi qua `applyBreakUi` từ sự kiện socket. `shouldIgnoreBreakEvent` chặn `break_ended` / `break_close` mang round khác round popup đang hiện (tick break của hiệp cũ), trừ khi payload có `force: true` (BE huỷ break khi `reset_all`, `start_ot`, `end_match`, `timer_start`).
- Chốt "không nhảy tăng khi dừng": RUNNING → dừng thì `displaySecs = min(prev, serverRemaining)`.
- `visibilitychange` tính lại mọi đồng hồ khi tab quay lại; wake lock giữ màn sáng khi đồng hồ chạy (chỉ có trên HTTPS/localhost, LAN http phải tắt Tự động khoá trên iPad).
- Đổi trận: `resetForMatchChange` xoá state, đặt offset về 0, rồi mới nhận snapshot trận mới.

---

## 7. Luồng chính

### 7.1 Giám định bấm điểm → duyệt hiệp (TTTTC)

```mermaid
sequenceDiagram
  autonumber
  participant J as Máy GĐ
  participant S as BE (khoá scoring:matchId)
  participant R as Redis
  participant T as TTT (match:id:referee)
  J->>S: score_update {red_striking:5, round:1}
  S->>R: đọc detail + phiếu, kiểm hiệp, nộp, duyệt, lockAt
  S->>R: HSET phiếu + technical/winning
  S-->>J: score_update
  S-->>T: score_update (live)
  J->>S: score_submit {round:1}
  S->>R: submitted=true
  S-->>T: score_submitted
  T->>S: score_approve {round:1}
  S->>R: approved=true, HSET score:live {"1": judges + danh tính}
  S-->>T: score_live_sync
  S->>R: ghi đè phiếu + timer hiệp 2 bằng mặc định, current_round=2
  S-->>T: score_approved {next_round}
  S-->>J: score_round_skipped (chỉ ghế chưa nộp)
```

Ghế chưa nộp lúc duyệt bị `skipped` và không có mặt trong `score:live[round].judges`. Ghế đã nộp rồi mở lại mà chưa gửi lại thì BE nộp thay trước khi duyệt.

### 7.2 Kết thúc trận → SQL → prod

1. TTT gửi `update_match_result` (bắt buộc `win_corner`) → `applyMatchResult` trong transaction → `detail.status=ENDED` → `match_result_updated`.
2. TTT gửi `end_match {matchId}` → peek queue (rỗng thì nhả trận cũ về `SCHEDULED` nếu còn `FIGHTING`, phát `slot_ended`, `shutdownOldMatch`, không có `match_changed`) → `initNextMatch` (`markMatchFighting`, nạp `detail`, timer R1) → đọc phân công trận kế (timeout 2 giây) → `switchSlot` (TTTTC trong khoá sàn, PRO không khoá; `advanceSlotMatch` = `LPOP` + `SET slot:match`) → dời ghế giám định → `shutdownOldMatch` (dừng tick, huỷ break/tự nộp, đóng cửa sổ) → phát `break_close(force)`, `match_changed`, `match_state_sync`, `timer_sync`.
3. Bỏ bước 1 mà bấm END MATCH: trận cũ về `SCHEDULED`, điểm còn trong Redis, **không** lên prod (không `FINISHED` nên result-sync và archive đều bỏ qua). Soi bằng checklist C5 trong [rà soát lọt dữ liệu venue](./261124-ra-soat-lot-du-lieu-venue.md); bối cảnh ở bảng mục 4 của [flow vận hành T12](./261124-flow-van-hanh-giai-thang-12.md).

---

## 8. Âm báo và lỗi chuông hết hiệp bị lặp

### 8.1 Cơ chế (`FE: src/hooks/useMatchSounds.ts`, `src/hooks/useTimerCues.ts`)

| Âm                      | File                                                                       | Kích hoạt                                                                                               | Phát ở đâu                                                 |
| ----------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Bắt đầu hiệp (`bell`)   | `boxing-bell.wav` (3.71 giây, 3 tiếng keng ở 0 / 0.25 / 0.5 giây rồi ngân) | `onClick` Start khi `timerStatus === "IDLE"` (`ControlPanel.tsx:268`, `TabletTimeControlPanel.tsx:226`) | **Chỉ máy vừa bấm**                                        |
| Hết hiệp (`endBell`)    | cùng `boxing-bell.wav`                                                     | `useTimerCues`: rời RUNNING và `Date.now() >= deadline - 250ms`                                         | **Mọi máy** mở `/score-system` hoặc `/tablet-time-control` |
| 10 giây cuối (`warn10`) | `10sCuoi.wav` (1.96 giây)                                                  | Cắt qua mốc `10 + CUE_LEAD_SECS` (0.1 giây)                                                             | Mọi máy như trên                                           |
| Hết 20 giây takedown    | `het20s.wav` (1.53 giây, tiếng liền)                                       | Deadline takedown                                                                                       | Mọi máy như trên                                           |

Web Audio: một `AudioContext` cho cả tab, mở khoá bằng cú chạm bất kỳ; file decode sẵn thành `AudioBuffer`, cache theo URL; mỗi lần phát tạo một `AudioBufferSourceNode` mới. Chống lặp: `shouldRing` cửa sổ 1.5 giây theo key **chỉ áp cho `bell` và `endBell`**, và chỉ trong một tab; `warn10` và `takedownEnd` không qua `shouldRing`, chỉ chống lặp bằng ref theo lượt chạy (`warn10FiredRef`, `takedownEndFiredRef`); `endBellFiredRef` cũng theo lượt chạy.

### 8.2 Chẩn đoán (25/11, đọc code; nguyên nhân chính người dùng xác nhận 25/11)

| Giả thuyết                                                                                                                       | Kết luận                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bell` và `endBell` dùng chung `boxing-bell.wav` gây phát lặp                                                                    | **Bác bỏ (chắc chắn cao).** Hai key chỉ chung `AudioBuffer` (dữ liệu bất biến); mỗi lần phát tạo node mới; `playEndBell` không gọi `bell`; chuông bắt đầu dùng chính buffer đó và nghe bình thường. Bản thân file là một hồi chuông, không phải hai                                                                                                                                                                                                                                                                                                                   |
| Một tab kích hoạt hai lần khi hết hiệp tự nhiên                                                                                  | **Không.** Chỉ một nguồn (cạnh RUNNING → dừng); `round_ended` không phát âm; BE chỉ phát một `timer_sync` rời RUNNING; break tự động giữ IDLE nên không tạo cạnh mới; StrictMode, mount đôi, listener đôi đều đã loại                                                                                                                                                                                                                                                                                                                                                 |
| **Nhiều nơi cùng kêu** (nguyên nhân chính; **người dùng xác nhận 25/11**: lúc test bị lặp, laptop đang mở 2 tab `/score-system`) | Mỗi tab mở `/score-system` hoặc `/tablet-time-control` (tablet mở qua QR, `RoundEndTab.tsx:348-368`) đều mount `useTimerCues` nên **mỗi tab tự kêu**, kể cả hai tab trên cùng một laptop; chống lặp 1.5 giây không chia sẻ giữa tab / máy. Chuông bắt đầu chỉ kêu ở tab bấm, khớp triệu chứng "bắt đầu bình thường, hết giờ lặp". Hai bản chuông 3 tiếng keng lệch ~100 ms nghe thành 6 tiếng keng; `het20s` là tiếng liền nên chồng lên nghe như một. Chưa chạy lại ca một tab để đối chứng                                                                          |
| **Pause khi còn ≤ 250 ms rồi Start lại** (ứng viên phụ, một máy)                                                                 | Không cần bấm đúng 0.0: bấm đúng 0.0 thì BE đã `STOPPED` và bỏ qua lệnh pause (`applyTimerPause` trả nguyên state khi không RUNNING). Pause trong 250 ms cuối → chuông lần 1 (deadline đã chạm trong dung sai); Start (từ PAUSED nên không có chuông bắt đầu) → `endBellFiredRef` bị xoá; BE đặt tick theo phần còn lại, hết giờ gần như ngay → chuông lần 2. Chỉ nghe hai lần khi từ Pause tới chuông lần 2 cách nhau từ 1.5 giây trở lên; Start sớm hơn thì `shouldRing` chặn. Gốc: chống lặp theo cửa sổ thời gian và theo lượt chạy, không theo `matchId + round` |

**Quy trình setup âm thanh tại sàn (cách vận hành giải trước, không cần sửa code):** iPad quét QR mở `/tablet-time-control`, người bấm giờ cầm iPad và **bấm Start trên iPad**, iPad nối loa Bluetooth; laptop `/score-system` **tắt tiếng**; mỗi sàn chỉ một tab `/score-system` và một tab tablet. `/tablet-time-control` phát đủ bốn âm như `/score-system` (cùng `useTimerCues`, cùng `playBell` khi bấm Start). Chuông hết hiệp, 10 giây cuối và hết 20 giây vẫn phát ở mọi tab nhưng chỉ loa iPad nghe được. Giới hạn: bấm Start trên laptop thì chuông bắt đầu phát ở laptop (đang tắt tiếng) nên loa không có tiếng bắt đầu; quên tắt tiếng laptop hoặc mở thêm tab điều khiển thì lặp lại. iPad phải được chạm ít nhất một lần sau khi mở trang (mở khoá âm thanh) và tắt Tự động khoá màn hình (LAN http không có wake lock).

### 8.3 Cách làm đề xuất (chưa sửa; sửa phải lập plan riêng theo `AGENTS.md`)

| Ưu tiên | Việc                                                                                                                                                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0      | Xác nhận nguồn lặp bằng log có sẵn `[matchSounds] play "endBell"` (`useMatchSounds.ts:127`) trên từng máy, chạy hết một hiệp không phải hiệp cuối. Mỗi máy 1 dòng = nhiều máy cùng kêu; một máy 2 dòng = kịch bản Pause/Start                                                                      |
| P1      | **Một chủ thể phát âm cho mỗi sàn.** Phương án A: chỉ máy gửi `timer_start` gần nhất phát cue (nhất quán với chuông bắt đầu). Phương án B: công tắc "Phát âm báo trên máy này" lưu `localStorage`. Rủi ro chung: máy giữ âm rớt mạng thì không ai kêu; phải thử ngoài sân. BTC chọn máy nào giữ âm |
| P1      | **Chống lặp theo `matchId:round`** thay cửa sổ 1.5 giây: ghi round vào ref khi đang chạy; chỉ xoá key khi hiệp được làm mới thật (`timer_reset`/`reset_all` về IDLE, `accumulated=0`) hoặc đổi trận                                                                                                |
| P2      | Tách `endBell` sang file riêng (giả thuyết của người dùng). **Không sửa được lặp**, chỉ giúp phân biệt bằng tai lúc test hoặc khi BTC muốn âm hết giờ khác âm bắt đầu. Giữ quy ước cắt sạch im lặng đầu file                                                                                       |
| P3      | Dọn `public/sounds/audio_2026-08-07_*.ogg` (thực chất M4A, không dùng); gỡ log chẩn đoán sau khi điều tra xong                                                                                                                                                                                     |

Kiểm sau sửa: (1) một máy, hiệp giữa và hiệp cuối, đúng 1 dòng log `endBell` mỗi hiệp; (2) hai máy cùng bật loa, chỉ máy giữ âm log; lặp lại với 10 giây và takedown (hai âm này không có dedup 1.5 giây); (3) Pause khi còn ≤ 250 ms, chờ hơn 1.5 giây rồi Start: tối đa 1 lần cho cùng `matchId:round`; (4) reset hiệp rồi chạy hết giờ: vẫn kêu; (5) đổi trận: hiệp 1 trận mới vẫn kêu.

Theo dõi ở mục `T12-SOUND-ENDBELL` trong [bảng việc T12](./giai-thang-12-20261119-1800.md).

---

## 9. Đồng bộ venue → prod

| Kênh                          | Cơ chế                                                                                                                                                                                                                                                                                                                                                                                                              | Điểm cần nhớ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kết quả + bộ ghế (tự động)    | Cron `ResultSync` 8 giây ở be-worker; cần `VENUE_MODE=1`, `STATUS_RESULT_SYNC=1`, `VENUE_EVENT_IDS`, `DEV_SYNC_URL` (https), `DEV_SYNC_API_KEY`. Hàng đợi = `matches` `FINISHED` có `dev_synced_at IS NULL`, ≤ 50 trận một lượt, cũ trước. Đặt `SYNC_FIGHTING=1` thì gửi thêm trận `FIGHTING` (không kèm `seats`; prod không hạ trận `FINISHED` về `FIGHTING`); mặc định tắt                                        | Body `{matches:[{matchId, status, winCorner, resultType, ..., eventId?, seats?}]}`. `seats` = toàn bộ dòng `match_assignments` của trận `FINISHED`; trận không có dòng ghế vẫn gửi nhưng không có `seats`. Đọc `match_assignments` lỗi thì lượt đó không gửi trận `FINISHED` nào (giữ NULL, thử lại lượt sau). Prod trả `acceptedIds / rejectedIds / seatErrors`. Venue chỉ đánh dấu `dev_synced_at` khi accepted, bằng `updateMany` có guard `status` / `updated_at` / `win_corner` / `result_type` và `dev_synced_at` vẫn NULL (hàng bị sửa sau snapshot thì giữ NULL, lượt sau gửi bản mới). Lỗi mạng: giữ NULL, lượt sau gửi lại |
| Ghế trên prod                 | `syncMatchSeatsFromVenue`: kiểm hợp đồng → transaction (đúng event TTTTC, người thuộc roster) → giống hệt thì không ghi, khác thì thay cả bộ + mirror TT đài                                                                                                                                                                                                                                                        | Lỗi: không ghi ghế nào, một document Mongo `audit_logs` `ASSIGNMENT_SYNC_FAILED`, kết quả trận vẫn accepted, venue không gửi lại                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Archive điểm (tay, cuối ngày) | `node scripts/push-score-archive.js <eventId>` (bước 1 tự chạy `backup-redis.js export`, trừ khi `--no-backup`) hoặc `POST /sync/push-score-archive` (không backup) → thu 4 khối Redis → `POST /sync/match-archive` theo lô 5 trận (mặc định, đổi bằng `ARCHIVE_BATCH_SIZE`; prod chặn trên 20) → Mongo prod upsert. Prod trả lỗi (ví dụ 413) thì venue đẩy lại từng trận; lỗi mạng thì ghi `failed`, chạy lại lệnh | Phải đẩy **trước** `reset_all` hoặc xoá DB venue. Đối soát 3 số MySQL FINISHED / Redis / prod                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Thứ tự deploy và rollback của đường `seats`: xem `AGENTS.md` và báo cáo mẹ §7.8c.

---

## 10. Quản lý hệ thống TTTTC: phần bổ trợ cho chấm điểm

Tóm tắt các điểm của phần phân công trọng tài mà lõi chấm điểm phụ thuộc. Nguồn quyết định đầy đủ là [báo cáo mẹ](../bao-cao-sap-xep-judge-vao-tran-dau.md); file này không thay thế.

| Chủ đề               | Điều lõi chấm cần biết                                                                                                                                                                                                                                                         | Nguồn                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Vai trong trận       | 3 giám định (bấm điểm), 1 TT đài (điều khiển), Trưởng sàn + Checkvar (không bấm gì, chỉ lưu tên). TTT duyệt phiếu là người thứ 7, ngoài bảng phân công                                                                                                                         | Báo cáo mẹ Phần 2                                                  |
| Nháp và chính thức   | Chỉ ghế **Duyệt chính thức** (`approved_at` khác NULL) mới nạp tên vào máy chấm và mirror `matches.referee_id`. Duyệt đề xuất chỉ lưu nháp                                                                                                                                     | §7.8a, `judge-identity-source.js`                                  |
| Danh tính tại bàn    | Giám định nhập PIN + chọn số ghế → TTT duyệt → BE tra `match_assignments` đã duyệt theo `position` → ghi tên vào `detail.judges`. Người khác ngồi thì giám định tự Xác nhận tên (`confirm_referee_name`, `source='desk'`). Đổi TT đài: `set_match_referee` trên màn điều khiển | §7.2.3, T12-REFEREE-DESK                                           |
| Luật trận đã xong    | Trận `FINISHED` thì không ai sửa ghế (BTC bị `PROTECTED`; giám định Xác nhận tên và TTT đổi TT đài đều bị `MATCH_FINISHED`), nên bộ ghế gửi lên prod là bộ cuối                                                                                                                | §7.8c, `referee-desk-writeback-service.js`                         |
| Ranh giới môi trường | Cloud/prod chuẩn bị → venue điều hành (nguồn đúng trong giải) → prod đối soát. Giải T12: venue xoá sạch + cold từ prod mỗi ngày, **venue chỉ chấm**, đổi người trong ngày đi đường tại bàn                                                                                     | §7.8, [flow vận hành T12](./261124-flow-van-hanh-giai-thang-12.md) |
| Trang `/matches`     | Chỉ quản lý trận MMA PRO; guard chặn `refereeId` cho trận TTTTC ở `match-service.js` là chủ ý                                                                                                                                                                                  | §7.5 câu 7                                                         |
| W.O                  | Trận W.O vẫn giữ ghế và gửi kèm lên prod; tới lượt trận W.O, TTT có popup "Chuyển trận kế"                                                                                                                                                                                     | T12-WO-SEATS, T12-WO-QUEUE                                         |

---

## 11. Hàm lõi

**BE**

| Hàm                                                              | File                                                             | Vai trò                                             |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------- |
| `sails.io.use`                                                   | `config/bootstrap.js:131`                                        | Xác thực socket `/`, gán `socket.data`              |
| `registerJudgeEvents` / `registerRefereeEvents`                  | `api/services/Scoring/socket-event.js`                           | Định tuyến event → helper (TTTTC / PRO)             |
| `withSlotLock`, `findLiveJudgeSockets`                           | `api/services/Scoring/judge-socket-registry.js`                  | Khoá RAM tuần tự; socket sống theo mã ghế           |
| `generatePin` / `verifyPin` / `handleJudgeLogin`                 | `api/services/Scoring/judge.js`                                  | PIN dùng một lần, phiên ghế 30 ngày                 |
| `resolveSeatForPin`                                              | `api/services/Scoring/judge-seat.js`                             | NEW / REJOIN / TAKEOVER                             |
| `onApproveJudge`                                                 | `api/helpers/socket/on-approve-judge.js`                         | Duyệt PIN, gắn ghế + danh tính, đá máy cũ           |
| `onUpdateScore`, `computeDerived`                                | `api/helpers/socket/on-update-score.js`                          | Ghi một trường điểm, công thức 10-9-8-7             |
| `markSubmittedAndNotify`                                         | `api/services/Scoring/judge-submit.js`                           | Nộp tay / tự nộp / nộp thay                         |
| `onApproveRoundScore`                                            | `api/helpers/socket/on-approve-round-score.js`                   | Chốt hiệp vào `score:live`, sang hiệp kế            |
| `openScoringWindow` / `runAutoSubmit` / `closeScoringWindow`     | `api/services/Scoring/scoring-window.js`                         | Khoá chấm 10 giây, tự nộp                           |
| `calcRemaining`, `buildTimerSync`, `resolveRoundDurationSeconds` | `api/services/Scoring/timer-service.js`                          | Thời gian còn lại, payload đồng hồ, thời lượng hiệp |
| `TimerTick.start`, `restoreAllTicks`                             | `api/services/Scoring/timer-tick.js`                             | `setTimeout` hết giờ; khôi phục sau restart         |
| `_onRoundTimeUp`, `withRoundLock`, `startBreakForRound`          | `api/services/Scoring/timer-callbacks.js`                        | Hết hiệp, khoá callback, break tự động              |
| `refereeConnected` / `judgeConnected`                            | `api/helpers/socket/`                                            | Join room, phát lại state khi nối                   |
| `onUpdateMatchResult`, `applyMatchResult`                        | `on-update-match-result.js`, `api/services/MMA/match-service.js` | Chốt kết quả vào SQL                                |
| `onEndMatch`, `advanceSlotMatch`                                 | `on-end-match.js`, `api/services/MMA/event-service.js`           | Chuyển trận                                         |
| `runOnce`                                                        | `api/services/Sync/result-sync-service.js`                       | Đẩy kết quả + ghế lên prod                          |
| `syncMatchSeatsFromVenue`, `writeDeskSeat`                       | `api/services/TTTTC/`                                            | Ghế trên prod; ghế đổi tại bàn                      |
| `collectMatchArchive` / `pushArchives`                           | `api/services/Sync/score-archive-service.js`                     | Archive điểm cuối ngày                              |
| `computeMatchVerdict`                                            | `api/services/Scoring/verdict.js`                                | Hoà → OT                                            |

**FE**

| Hàm                                                                                                           | File                                   | Vai trò                                         |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| `useScoringSocket` (+ handler `timer_sync`, vòng RAF, `applyBreakUi`, `resetForMatchChange`, `getTimerRound`) | `src/hooks/useScoringSocket.ts`        | Hook trung tâm của phòng chấm                   |
| `ScoringSocketProvider`                                                                                       | `src/context/ScoringSocketContext.tsx` | Bọc hook, đổi trận, đồng bộ URL                 |
| `useJudgeSocket` (+ `adoptMatch`, `scoring_window`, `getServerNow`)                                           | `src/hooks/useJudgeSocket.ts`          | Socket máy giám định, khoá chấm theo giờ server |
| `usePendingPinSocket`                                                                                         | `src/hooks/usePendingPinSocket.ts`     | Ghép PIN                                        |
| `useTimerCues`, `useMatchSounds`                                                                              | `src/hooks/`                           | Âm báo theo mốc, wake lock                      |
| `resolveDisplayRound`, `sumWinningScores`                                                                     | `src/utils/scoringMatchState.ts`       | Hiệp hiển thị, tổng điểm cho SC4 / head-judge   |

---

## 12. Rủi ro và điểm hở đã biết

Tất cả là quan sát từ đọc code ngày 25/11, **chưa tái hiện**. Mục được xử lý thì đánh dấu và ghi vào mục 14.

| ID  | Mô tả                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Mức                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| B1  | `score_approve` không idempotent: gửi lại cho hiệp đã duyệt (không phải hiệp cuối) ghi đè phiếu hiệp kế bằng mặc định và đặt lại `current_round` (`on-approve-round-score.js`, không kiểm hiệp đã duyệt / `round === current_round`) — **còn mở**. Phần timer **đã sửa 25/11** (plan `plans/261125-2242-duyet-diem-khong-ghi-de-timer-hiep-ke`): trước đó lần duyệt nào cũng ghi đè `roundState` hiệp kế bằng mặc định, không phát `timer_sync`; đã quan sát thật trên event 49 (trận 73, 76): thời lượng TTT đặt bị về mặc định, break tự động đang chạy bị tắt cờ nên `_onBreakTimeUp` không phát `break_ended` và popup break đứng 0:00 tới khi TTT bấm close; duyệt muộn còn đưa hiệp kế đang chạy về IDLE. Nay dựng bằng `RedisService.setNX`, chỉ khi hiệp kế chưa có | Cao nếu FE không chặn bấm đúp (phần còn mở)  |
| B2  | `score_edit` đăng ký hai lần (`socket-event.js:83` và `:107`), không lấy khoá trận: mỗi lệnh chạy hai lần (audit và phát đôi). `confirm_round` cũng đọc-sửa-ghi `score:live[round]` không khoá trận, có thể đè lẫn với `score_approve` / `score_edit` `[SUY LUẬN]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Trung bình                                   |
| B3  | `advanceSlotMatch` không nguyên tử (`LPOP` rồi `SET slot:match`); crash ở giữa làm trận rời queue mà sàn vẫn trỏ trận cũ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Thấp                                         |
| B4  | Mọi khoá, tick, registry ở RAM; chạy hai `be-app` là hỏng, không có cơ chế chặn khởi chạy trùng                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Cao nếu vi phạm nguyên tắc 18                |
| B5  | Không có log từng cú bấm điểm; khiếu nại "bấm nhầm" chỉ dựng lại từ phiếu đã nộp và `score:live`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Trung bình                                   |
| B6  | TTT tin `matchId/format/scopeId/slotId` từ query. `update_match_result` còn lấy `matchId` từ payload (ghi SQL theo đó) nhưng phát về phòng theo `socket.data`. Cùng nhóm chưa đối chiếu `SLOT_MATCH`: handler timer (kể cả `reset_all`), `confirm_round`, `score_edit`, `get_score_live`, `reject_judge`. FE mở socket mới khi đổi trận nên rủi ro thực tế thấp                                                                                                                                                                                                                                                                                                                                                                                                             | Thấp                                         |
| B7  | PRO: `score_update` không khoá, không kiểm đã nộp / cửa sổ khoá; `score_submit` không chống nộp đôi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Chỉ PRO                                      |
| B8  | TTL lệch nhau (phiếu 1 ngày, `detail` 30 ngày, `score:live` vô hạn, audit 7 ngày trượt); phiếu tạo khi giám định vào muộn không có TTL; `has_ot/ot_round` chỉ ở Redis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Thấp                                         |
| B9  | Audit `PIN_GENERATED` ghi PIN dạng rõ vào `mma:match:null:audit`. PIN đã dùng còn nằm trong `detail.judges[].pin`, nên đi theo `match_state_sync` tới phòng sàn; PIN dùng một lần nên rủi ro thấp                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Thấp                                         |
| B10 | `AuditService.log` không try/catch. `on-timer-start.js` lưu state RUNNING (`:54`), gọi audit (`:56`), rồi mới `TimerTick.start` (`:73`) và phát `timer_sync`: audit lỗi thì Redis ghi RUNNING nhưng không có tick, các màn không nhận snapshot (chỉ `restoreAllTicks` khi restart mới vá). Các handler timer khác cùng mẫu                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Thấp (Redis vừa ghi được thì RPUSH hiếm lỗi) |
| F1  | Màn chiếu 1/2/3 không đọc `isConnected`: rớt mạng vẫn đếm từ snapshot cuối, không cảnh báo. Reconnect chỉ 10 lần rồi dừng hẳn, không có nút nối lại                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Cao                                          |
| F2  | Offset một chiều không trừ RTT, đo lại mỗi `timer_sync`: các màn lệch nhau hàng chục đến vài trăm ms `[SUY LUẬN]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Trung bình                                   |
| F3  | `emitUpdateMatchResult` đăng ký thêm `once(match_result_updated)` mỗi lần gọi và không gỡ khi lệnh lỗi; listener treo sẽ bắn `end_match` khi có `match_result_updated` về sau (BE phát cả room sàn, kể cả do máy khác). Nút xác nhận ở `EndMatchPopup` khoá bằng `isLoading` nên bấm đôi liền tay khó xảy ra. Đường này chỉ dùng ở tablet và nhánh không-TTTTC của `ControlPanel`; `ControlPanel` TTTTC lưu kết quả bằng HTTP `updateRefMatchResult` rồi mới emit `end_match`                                                                                                                                                                                                                                                                                               | Trung bình                                   |
| F4  | Hai bộ điều khiển cùng bấm `break_start`: chỉ chặn bằng state cục bộ, BE đặt lại `lastStartedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Trung bình                                   |
| F5  | Nút `takedown_resume` có hàm, không có nút gọi; tạm dừng takedown xong chỉ còn đóng hoặc bấm lại 20s (xoá tích luỹ)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Trung bình                                   |
| F6  | Chuông hết hiệp lặp (mục 8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Đang theo dõi                                |
| F7  | Bản xem trước `Scoreboard2` ở bàn TTT hiện mọi phiếu đã duyệt; màn chiếu thật chỉ hiện hiệp đã chốt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Trung bình                                   |
| F8  | Context value tạo mới mỗi render trong khi RAF đổi `displaySecs` mỗi frame: mọi component dùng context re-render ~60 lần/giây `[SUY LUẬN về chi phí]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Trung bình                                   |
| F9  | `sessionId` đi qua query string và URL tablet (`?token=`); `NEXT_PUBLIC_SOCKET_URL` là IP LAN cứng                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Trung bình                                   |
| F10 | Chú thích lỗi thời: `useTimerCues.ts:9-12` (0.3 giây, thực 0.1), `:57-66` (FE tự emit `break_start`, nay không còn), `ScoringSocketContext.tsx:110`, phần nói `confirmedRounds` lưu `localStorage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Thấp                                         |

Kết quả nghiệm thu ngày 25/11: xem mục 14.

---

## 13. Câu hỏi còn mở

1. Chuông lặp: lúc test có bao nhiêu máy mở `/score-system` hoặc `/tablet-time-control` và bật loa; hai tiếng cách nhau dưới 0.5 giây hay vài giây? BTC muốn âm phát ở máy nào?
2. Bấm đúp `score_approve` (B1): FE chỉ ẩn nút sau khi nhận `score_approved`; `emitScoreApprove` không có cờ đang gửi (`FE: useScoringSocket.ts:1933`). Khoảng từ lúc gửi tới lúc nhận vẫn gửi được hai lệnh; cần thử ngoài sân.
3. Giải T12 có cần log từng cú bấm (B5) để xử lý khiếu nại không?
4. Hiệp cuối hết giờ: FE dựa `STOPPED` hay `round_ended` để đặt `finished`? Cần kiểm khi chạy thật.
5. Break mặc định: BE 60 giây, comment FE `BreakTimerBlock` nói 20 giây; FE luôn ghi đè bằng `timer_sync` nhưng nên thống nhất comment.
6. Có yêu cầu hiển thị mất kết nối và nút nối lại trên màn chiếu (F1) không?
7. Backup Redis định kỳ: chỉ có AOF (volume Redis, mất khi `docker compose down -v`) và `scripts/backup-redis.js export`, chạy tay hoặc do `scripts/push-score-archive.js` tự gọi ở bước 1 (trừ khi `--no-backup`; gọi thẳng `POST /sync/push-score-archive` thì không backup). Không có job backup Redis theo lịch; mất Redis trước khi archive là mất điểm chi tiết.
8. `docs/AIC` ghi `socket.io-redis`; code dùng `@socket.io/redis-adapter` (`config/bootstrap.js:54`). `package.json` còn `@sailshq/socket.io-redis` không được require. Cần chạy lại generator AIC và cân nhắc gỡ dependency thừa.

Nguồn nghiên cứu đầy đủ (bảng payload từng event, 30 hàm BE, 25 hàm FE, 19 rủi ro FE) được ba agent tạo trong phiên 25/11, lưu ở bộ nhớ phiên, không nằm trong repo. Nội dung cốt lõi đã chép vào file này.

---

## 14. Lịch sử cập nhật

| Ngày       | Thay đổi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Mốc code                                                                   | Mức bằng chứng                                                                                                                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 25/11/2026 | Tạo tài liệu: stack, nguyên tắc nền, lưu trữ Redis/Mongo/MySQL, socket, đồng hồ, luồng chính, chẩn đoán chuông lặp (bác giả thuyết dùng chung file), đồng bộ venue → prod, tóm tắt TTTTC, rủi ro B1–B9 / F1–F10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | BE `8626128`, FE `2eed9b2`                                                 | Đọc code; tự kiểm lại `useMatchSounds.ts`, `useTimerCues.ts`, đăng ký `score_edit` hai lần, ghi `current_round` khi duyệt. Chưa chạy thử                                                                                                                                                                                 |
| 25/11/2026 | **Nghiệm thu bằng đọc code** (3 agent đối chiếu độc lập: BE 165 khẳng định, FE 101, đồng bộ / TTTTC / link / mermaid 99). Sửa 13 chỗ SAI: sơ đồ 7.1 có dấu `;` làm mermaid lỗi và sai thứ tự (`score_approved` phát sau khi đổi `current_round`); sơ đồ 6.3 thiếu chuyển trạng thái (`timer_adjust` mọi trạng thái, `medical_start` → PAUSED); medical không có tick ở BE; lệnh đồng hồ bị bỏ qua không phát `timer_sync`; `judgeId` là mã ngẫu nhiên sinh khi tạo PIN; `breakTimer` / `medicalBoth` không có `accumulated`; audit không bọc try/catch (thêm B10); `ioredis` còn làm nền BullMQ; nối lại phát lại cả phiếu đã duyệt ở hiệp cuối / OT; OT 60 giây đổi được bằng env; checklist C5 trỏ sai file. Bổ sung: thời lượng hiệp chính đủ số và thứ tự ưu tiên; `score_approve` ghi đè timer hiệp kế (B1); `end_match` chỉ có `matchId` từ `ControlPanel` TTTTC; `shouldRing` chỉ áp `bell` / `endBell`; ca Pause/Start chính xác hoá thành Pause khi còn ≤ 250 ms; chi tiết result-sync / archive; `docs/` và `AGENTS.md` bị gitignore. Ngoài file: sửa dòng trích `match-result.js` trong flow T12, cập nhật T12-SOUND-ENDBELL và dòng trỏ sổ chung (B1–B10) | BE `8626128`, FE `2eed9b2`                                                 | Đọc code; tự kiểm lại hằng thời lượng, thứ tự `resolveRoundDurationSeconds`, medical không tick, thứ tự audit / tick trong `on-timer-start.js`, thứ tự phát khi duyệt, phát lại `score_submitted`, cách sinh `judgeId`, gitignore. 5/5 sơ đồ mermaid parse OK bằng mermaid 11 (Chromium headless). Chưa chạy thử hành vi |
| 25/11/2026 | Mục 8.2: người dùng xác nhận nguyên nhân chuông lặp (laptop mở 2 tab `/score-system` lúc test); thêm quy trình setup âm thanh tại sàn (iPad `/tablet-time-control` bấm Start + loa Bluetooth, laptop tắt tiếng, mỗi sàn một tab mỗi loại) và giới hạn của nó                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | BE `8626128`, FE `2eed9b2`                                                 | Người dùng quan sát; đọc code `TabletTimeControlPanel.tsx:110,226`. Chưa chạy lại ca một tab                                                                                                                                                                                                                             |
| 25/11/2026 | Sửa phần timer của B1: `score_approve` dựng timer hiệp kế bằng `RedisService.setNX` (mới), không còn đè `roundState` hiệp kế đã tạo lúc hết giờ. Khắc phục: thời lượng hiệp kế về mặc định sau khi duyệt, popup break đứng 0:00 khi duyệt trong lúc break (không có `break_ended`), duyệt muộn đưa hiệp kế đang chạy về IDLE. Phần idempotent của B1 còn mở                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | BE `3066838` (đã push `feat/update-score-judge`), FE `d2220c4` (không đổi) | Đã code; đã pass unit (2 ca hồi quy FAIL trước khi sửa, PASS sau; `npm test` 179/180 suite, suite hỏng `tests/ticket/checkin-mobile-sync.test.js` không liên quan); smoke `SET NX` trên Redis local; nguyên nhân quan sát thật qua audit event 49 trận 73, 76. Chưa smoke trình duyệt                                    |
