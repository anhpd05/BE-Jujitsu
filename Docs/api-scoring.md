# API scoring (vai writer)

Tài liệu cho người làm **laptop sân** (đợt 4), người làm `BaseWeb-Jujitsu` (màn "Truy xuất điểm") và người vận hành.
Writer là cổng API trên cloud dành cho laptop sân: nhận điểm theo hiệp, chuyển lệnh mở trận, hủy mở trận, lấy gói ngày
sang competition (S1), chốt kết quả bằng tin E1, và lưu phiếu thô ở Mongo `scoring_db`. Laptop sân **không bao giờ gọi
thẳng competition**. Ví dụ JSON trong file này dựng theo code (DTO, service), chưa lấy từ response thật, trừ khi ghi
khác. Swagger để tra thêm: `http://localhost:3100/api/docs` → chọn **scoring**.

App khán giả xem **điểm trực tiếp** của một trận qua API và Socket.IO, không cần đăng nhập: mục 8.

Phạm vi đợt 3: **kênh V** (5 lệnh cho laptop sân) và **API tra phiếu** cho CMS. Venue tại sân (Redis, Socket.IO, đồng
hồ, PIN; đợt 4) là app riêng `apps/scoring-venue`: [api-scoring-venue.md](api-scoring-venue.md). Ngoài phạm vi BTL: vai
live (cổng 3003), xuất lịch sử điểm, khóa cho cổng S1. Hợp đồng S1/E1 với
competition ở [api-competition.md](api-competition.md) mục 12; vị trí scoring trong hệ thống ở
[cau-truc-du-an.md](cau-truc-du-an.md) mục 3 và 4. Code nằm ở `apps/scoring/src/features/matches/`
(xem `context.md` trong thư mục đó).

## 1. Bật writer ở máy dev

Cần Tailscale (Mongo, RabbitMQ trên VPS). Biến môi trường của scoring (`apps/scoring/.env`, mẫu ở
`apps/scoring/.env.example`); thiếu hoặc sai biến nào thì service không khởi động:

| Biến                   | Giá trị                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                 | `3005` (mặc định)                                                                                                                                             |
| `MONGO_URL`            | Bắt buộc, bắt đầu bằng `mongodb://`. Máy dev: `mongodb://scoring_user:<mật khẩu>@<IP Tailscale>:27019/scoring_db?authSource=scoring_db&directConnection=true` |
| `JWKS_URL`             | Bắt buộc, JWKS của identity (kiểm token của API tra phiếu), ví dụ `http://localhost:3001/api/.well-known/jwks.json`                                           |
| `RABBITMQ_URL`         | Bắt buộc, bắt đầu bằng `amqp://`. Máy dev đặt ở `BE-Jujitsu/.env` gốc (Nx tự nạp), **không** đặt trong `apps/scoring/.env`                                    |
| `COMPETITION_TCP_HOST` | Máy chạy cổng TCP của competition (S1); mặc định `127.0.0.1`, trong container là `competition`                                                                |
| `COMPETITION_TCP_PORT` | `4002` (mặc định)                                                                                                                                             |
| `VENUE_API_KEY`        | Bắt buộc, **ít nhất 32 ký tự**: khóa laptop sân gửi trong header `x-venue-key`                                                                                |

Sinh khóa mới: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Không ghi khóa vào git.

**Máy dev dùng RabbitMQ vhost `dev`:** `RABBITMQ_URL` trỏ `amqp://<user>:<mật khẩu>@<IP Tailscale>:5672/dev`. Competition
production đang nghe queue `competition.match-finished` ở vhost mặc định; nếu máy dev dùng vhost mặc định, tin E1 của
bạn có thể bị competition production lấy mất. Chi tiết ở [api-competition.md](api-competition.md) mục 12.1.

Gateway cần `SCORING_URL=http://localhost:3005` trong `apps/gateway/.env` (mẫu ở `apps/gateway/.env.example`), rồi chạy:

```bash
npx nx run-many -t serve -p identity gateway competition scoring
```

Gateway nghe `http://localhost:3100`. Kiểm: `http://localhost:3100/api/scoring/health` trả `{"status":"ok",...}`
(ping Mongo `scoring_db`, 503 khi Mongo không trả lời).

**Trên VPS** (`docker-compose.apps.yml`): ba biến bí mật điền trong Coolify **trước khi deploy**:
`SCORING_MONGO_URL`, `SCORING_RABBITMQ_URL` (vhost mặc định), `SCORING_VENUE_API_KEY`. Thiếu một biến thì `docker
compose` dừng cho cả 5 service. Các biến còn lại đã ghi sẵn trong compose (`JWKS_URL`, `COMPETITION_TCP_HOST=competition`,
`COMPETITION_TCP_PORT=4002`). Production: `https://api.anhpddev.com/api/scoring/...`.

## 2. Kênh V: laptop sân gọi writer

Mọi route nằm dưới `/api/scoring/venue/...` (qua gateway). **Xác thực bằng API key**, không dùng JWT: gửi header

```text
x-venue-key: <VENUE_API_KEY>
```

Thiếu hoặc sai khóa → **401** `VENUE_KEY_INVALID`. Body JSON, `Content-Type: application/json`. Body có trường lạ
hoặc sai khuôn → **400** `VALIDATION_ERROR` (kèm `details` liệt kê từng dòng lỗi). Id trận (`:id`) là `matches.id` của
competition (lấy từ gói ngày).

| Lệnh | Method và path                  | Body                                                                             | Trả về (200)                                                |
| ---- | ------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1    | `GET day-package?eventId=&day=` | (không có)                                                                       | Nguyên gói ngày của competition (mục 2.1)                   |
| 2    | `POST matches/:id/open`         | `{ openId, match }`                                                              | `{ matchId, status, openId }`                               |
| 3    | `POST matches/:id/abort`        | `{ openId }`                                                                     | `{ matchId, status, openId }`                               |
| 4    | `PUT matches/:id/rounds/:round` | `{ openId, judges[] }`                                                           | `{ matchId, round, judges }` (`judges` là số phiếu đã nhận) |
| 5    | `POST matches/:id/finish`       | `{ openId, winCorner, resultType, finishRound, finishTime, description, match }` | `{ matchId, openId }`                                       |

Ràng buộc chung: `eventId`, `id` là số nguyên 1..2147483647; `day` 1..366; `round` 1..20; `openId` chuỗi 1–64 ký tự.

### 2.1 Gói ngày

`GET /api/scoring/venue/day-package?eventId=11&day=1` → scoring gọi S1 `day-package.get`, trả **nguyên** gói như
[api-competition.md](api-competition.md) mục 12.2 (`event_id`, `event_name`, `day`, `date`, `published_at`, `slots[]` với
`matches[]`). Không ghi gì vào Mongo. Lỗi của competition giữ nguyên mã (`EVENT_NOT_FOUND` 404, `DAY_NOT_FOUND` 404,
`DAY_NOT_PUBLISHED` 409).

### 2.2 `match`: thông tin trận lấy từ gói ngày

`open` và `finish` đều kèm `match`. Scoring cần nó để tra phiếu theo `bout` và hiện tên VĐV.

```json
{
  "eventId": 11,
  "bout": 3,
  "category": "Nam 62kg",
  "round": "Tứ kết",
  "red": { "name": "Nguyễn Văn A", "club": "CLB Hà Nội" },
  "blue": { "name": "Trần Văn B", "club": "CLB Huế" }
}
```

Quy tắc: `bout` là số nguyên hoặc `null` (phải gửi, không được bỏ trường); `category` 1–255 ký tự, `round` 1–100 ký tự
(nhãn vòng như "Tứ kết"); `red`, `blue` là `{ name, club }` mỗi cái 1–255 ký tự. Thiếu `match` hoặc thiếu một trong các
object lồng → 400.

### 2.3 Lệnh `open`

```json
{ "openId": "open-20261209-0001", "match": { "...": "như mục 2.2" } }
```

Thứ tự: **S1 `match.start` trước, Mongo sau.**

1. Gọi S1 `match.start { matchId, openId }`. Competition đổi trận từ chờ đấu sang đang đấu và lưu `openId`.
2. Đọc trả lời của S1:
   - trận `FINISHED` → **409** `MATCH_ALREADY_FINISHED`, không ghi gì (ghi sẽ xóa phiếu và kết quả);
   - không phải `FIGHTING` với đúng `openId` này (hiếm: một lệnh `open` khác vừa đổi mã giữa chừng) → **409** `STALE_OPEN_ID`;
   - còn lại (đang đấu đúng mã này) → ghi hồ sơ vào Mongo.
3. Ghi hồ sơ (`writeOpening`): cùng `openId` với hồ sơ hiện có thì giữ nguyên phiếu (gửi lại vô hại); khác mã hoặc chưa có
   hồ sơ thì **xóa phiếu cũ** và lưu mã mới. Hồ sơ đã có kết quả thì không ghi, trả 409 `MATCH_ALREADY_FINISHED`.

Trả về trả lời của S1: `{ "matchId": 38, "status": "FIGHTING", "openId": "open-20261209-0001" }`.

### 2.4 Lệnh `abort`

Thứ tự: S1 `match.abort` trước, Mongo sau. Competition đưa trận đang đấu (đúng mã) về chờ đấu. Rồi scoring xóa phiếu và
mã ở Mongo **chỉ khi** hồ sơ mang đúng `openId` này và chưa có kết quả. S1 báo trận đã `FINISHED` (ví dụ BTC nhập kết quả
tay trên CMS khi đang đấu) → **409** `MATCH_ALREADY_FINISHED`, không xóa gì. S1 báo trận vẫn đang đấu với mã khác (venue
khác đang giữ trận, hoặc lần mở này chưa lên cloud) → **409** `STALE_OPEN_ID`, không xóa gì: lệnh hủy không có tác dụng và
sân phải biết điều đó. Trận đã về chờ đấu (đã hủy rồi) thì không làm gì và **không báo lỗi**, nên gửi lại lệnh hủy là vô
hại. Trả về trả lời của S1.

### 2.5 Lệnh `rounds` (lưu phiếu một hiệp)

TTT duyệt hiệp nào thì laptop gửi phiếu hiệp đó. Chỉ ghi Mongo, không gọi competition.

```json
{
  "openId": "open-20261209-0001",
  "judges": [
    {
      "seat": "J1",
      "name": "Giám định 1",
      "skipped": false,
      "red": {
        "out_of_bound": 0,
        "minus_point": 0,
        "plus_2point": 1,
        "takedown": 1,
        "striking": 1,
        "finishes": 0,
        "warning": 0,
        "technical": 4,
        "winning": 10
      },
      "blue": {
        "out_of_bound": 0,
        "minus_point": 0,
        "plus_2point": 0,
        "takedown": 1,
        "striking": 1,
        "finishes": 0,
        "warning": 0,
        "technical": 2,
        "winning": 9
      }
    }
  ]
}
```

- `judges`: 1–5 phiếu, mỗi `seat` (`J1`..`J5`) một phiếu (trùng ghế → 400). `name` tối đa 255 ký tự. `skipped: true`
  là ghế không nộp phiếu lúc TTT duyệt.
- Mỗi góc (`red`, `blue`) có đủ 9 trường số nguyên không âm, tối đa 999: `out_of_bound`, `minus_point`, `plus_2point`,
  `takedown`, `striking`, `finishes`, `warning` (tối đa 3), `technical`, `winning`. Writer **lưu đúng như sân gửi**, không
  tự tính lại điểm.
- Gửi lại cùng hiệp thì **ghi đè** hiệp đó. Hiệp khác không bị đụng.
- `openId` không khớp mã hiện hành: hồ sơ chưa tồn tại → **404** `MATCH_NOT_OPENED`; hồ sơ có nhưng mã khác hoặc đã
  hủy mở → **409** `STALE_OPEN_ID`.
- Writer không chặn lưu phiếu sau khi trận đã có kết quả (cùng `openId`); sân không cần làm vậy.

### 2.6 Lệnh `finish` (chốt trận)

```json
{
  "openId": "open-20261209-0001",
  "winCorner": "RED",
  "resultType": "DECISION",
  "finishRound": 3,
  "finishTime": "1:45",
  "description": "Thắng điểm sau 3 hiệp",
  "match": { "...": "như mục 2.2" }
}
```

- `winCorner`: `RED` hoặc `BLUE`. Bốn trường còn lại **bắt buộc có mặt**, không ghi thì gửi `null`: `resultType` (`KO`,
  `TKO`, `SUBMISSION`, `DECISION`, `WALKOVER`), `finishRound` (1–20), `finishTime` (`M:SS` hoặc `MM:SS`), `description`
  (tối đa 1000 ký tự).
- Thứ tự: **Mongo trước, E1 sau.**
  1. Lưu kết quả vào Mongo (chưa có hồ sơ thì tạo, kèm `match`; trận chưa mở vẫn nhận kết quả).
  2. Gửi tin E1 `match.finished` vào RabbitMQ và **chờ RabbitMQ xác nhận đã nhận tin** (tối đa 5 giây).
  3. Trả **200** khi cả hai xong. RabbitMQ chưa nhận → **503** `BROKER_UNAVAILABLE`, sân gửi lại đúng lệnh này.
- Kết quả đầu tiên của một lần mở là **cố định** (mục 4): gửi lại y hệt → 200 và gửi E1 lại (competition bỏ qua tin trùng
  đúng kết quả); gửi kết quả khác → **409** `RESULT_ALREADY_RECORDED`, không gửi E1. Mã `openId` khác mã hiện hành →
  **409** `STALE_OPEN_ID`.
- 200 nghĩa là RabbitMQ đã **nhận** tin, không phải competition đã **ghi** xong: competition xử lý bất đồng bộ (thường
  dưới một giây). Muốn kiểm thì đọc lại trận ở `GET /api/competition/admin/matches/:id` (`status` thành `FINISHED`).

## 3. Quy ước lỗi cho sân

Lỗi trả dạng `{ statusCode, code, message, requestId, service }`; sân đọc `code` để rẽ nhánh, báo `requestId` khi cần tra
log. Quy ước gửi lại:

| Nhóm         | Mã                              | Sân làm gì                                                    |
| ------------ | ------------------------------- | ------------------------------------------------------------- |
| **4xx**      | lỗi nghiệp vụ hoặc dữ liệu sai  | **Không gửi lại**, báo cho TTT                                |
| **502**      | `COMPETITION_CONTRACT_MISMATCH` | **Không gửi lại**: hai bên lệch hợp đồng, là bug cần sửa code |
| **5xx khác** | 503, 504, 500                   | **Gửi lại đúng lệnh đó** (an toàn, xem dưới)                  |

Gửi lại luôn an toàn: S1 idempotent theo `openId`; lưu phiếu ghi đè được; lưu kết quả gửi lại y hệt được.

| Mã                              | HTTP | Khi nào                                                                                                          |
| ------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------- |
| `VENUE_KEY_INVALID`             | 401  | Thiếu hoặc sai header `x-venue-key`                                                                              |
| `VALIDATION_ERROR`              | 400  | Body hoặc tham số sai khuôn (có `details`)                                                                       |
| `MATCH_NOT_OPENED`              | 404  | `rounds` cho trận chưa có hồ sơ ở scoring (chưa `open`)                                                          |
| `MATCH_ALREADY_FINISHED`        | 409  | `open`/`abort` trận đã `FINISHED`, hoặc hồ sơ ở scoring đã có kết quả                                            |
| `STALE_OPEN_ID`                 | 409  | `openId` không phải mã hiện hành (đã bị mở lại bằng mã mới, hoặc đã hủy); `abort` khi trận đang đấu theo mã khác |
| `RESULT_ALREADY_RECORDED`       | 409  | `finish` mang kết quả khác kết quả đã chốt của lần mở này                                                        |
| `COMPETITION_CONTRACT_MISMATCH` | 502  | Competition trả lỗi sai khuôn (`VALIDATION_FAILED` hoặc lỗi dạng chuỗi): hai bên lệch hợp đồng                   |
| `COMPETITION_UNAVAILABLE`       | 503  | Không nối được cổng TCP competition, hoặc competition lỗi hạ tầng (5xx)                                          |
| `BROKER_UNAVAILABLE`            | 503  | RabbitMQ chưa xác nhận tin E1 trong 5 giây (`finish`)                                                            |
| `COMPETITION_TIMEOUT`           | 504  | Competition không trả lời S1 trong 3 giây                                                                        |
| `INTERNAL_ERROR`                | 500  | Lỗi lạ, ví dụ Mongo lỗi (đã ghi log)                                                                             |

Lỗi nghiệp vụ của competition qua S1 được **giữ nguyên mã và HTTP status** (mọi mã có `status` dưới 500), xem
[api-competition.md](api-competition.md) mục 12.2: `MATCH_NOT_FOUND` 404, `MATCH_IS_BYE` 409, `MATCH_NOT_PUBLISHED` 409,
`MATCH_NOT_READY` 409 (cho `open`, `abort`); `EVENT_NOT_FOUND` 404, `DAY_NOT_FOUND` 404, `DAY_NOT_PUBLISHED` 409 (cho gói
ngày).

Thời gian chờ: S1 tối đa 3 giây, E1 tối đa 5 giây, Mongo chọn server tối đa 10 giây. Gateway cắt request sau 10 giây
(504 `GATEWAY_TIMEOUT`): khi Mongo chết sân có thể nhận 504 từ gateway, vẫn là 5xx nên gửi lại đúng lệnh.

## 4. Luật `openId`

`openId` là mã **một lần mở trận** do laptop sân tự sinh (1–64 ký tự, ví dụ `open-20261209-0001`). Scoring dùng nó để
phân biệt lệnh của lần mở hiện hành với lệnh cũ tới muộn.

- **Mở lại bằng mã mới** (laptop sập rồi mở lại): competition lưu mã mới; scoring **xóa phiếu của lần mở cũ**, lưu mã
  mới. Phiếu và kết quả chỉ thuộc về một mã tại một thời điểm.
- **Lệnh mang mã cũ → 409 `STALE_OPEN_ID`** (`rounds`, `finish`, và `abort` khi trận đang đấu theo mã khác). Riêng `open` không bị chặn vì mã cũ: competition cho
  `open` mã mới ghi đè mã đang giữ (laptop sân sập rồi mở lại), nên mã cũ nào tới sau cùng sẽ thắng, xem điều kiện 3 bên dưới.
- **Hủy chỉ xóa khi chưa có kết quả**: `abort` đúng mã và chưa chốt thì xóa phiếu, xóa mã; trận đã `FINISHED` → 409
  `MATCH_ALREADY_FINISHED`; trận đang đấu theo mã khác → 409 `STALE_OPEN_ID`; trận đã về chờ đấu thì không làm gì.
- **Chốt trận chưa mở vẫn nhận**: `finish` cho trận chưa có hồ sơ thì tạo hồ sơ từ `match` rồi gửi E1 (luật "kết quả từ
  sân luôn được ghi" của competition).
- **Kết quả đầu tiên của một lần mở là cố định**: đã lưu rồi thì gửi lại y hệt (đủ 5 trường: `winCorner`, `resultType`,
  `finishRound`, `finishTime`, `description`) là 200; gửi khác là 409 `RESULT_ALREADY_RECORDED`. Lý do: competition chỉ
  bỏ qua tin E1 trùng đúng 5 trường này, khác một trường là ghi đè người thắng, nên scoring chặn trước khi gửi E1.
- **Không bao giờ xóa kết quả đã chốt**: `open` lên hồ sơ đã có kết quả luôn là 409 `MATCH_ALREADY_FINISHED`, kể cả khi
  E1 đã gửi nhưng competition chưa xử lý xong nên trận vẫn `FIGHTING`.

**Điều kiện laptop sân phải giữ** (writer không khóa theo trận, nên không tự chặn được các tình huống này):

1. Một trận chỉ do **một laptop** điều khiển.
2. Lệnh của một trận gửi **tuần tự**: chờ trả lời xong mới gửi lệnh sau.
3. **Không gửi lại `open` của mã đã bị thay** bằng mã mới. Lệnh `open` cũ tới muộn có thể đè lần mở mới.

## 5. API tra phiếu (CMS)

```text
GET /api/scoring/admin/events/:eventId/scores?bout=3
Authorization: Bearer <access token>
```

- Quyền **`MATCH_SCORES_VIEW`** ("Xem phiếu điểm của trận"; yêu cầu kèm `MATCHES_LIST`, `EVENTS_LIST`). SUPER_ADMIN có
  sẵn; role khác phải được gán. Danh mục quyền nằm ở `libs/contracts/src/lib/permissions.ts`; identity ghi mã vào bảng
  `permissions` mỗi lần khởi động (deploy lại identity sau khi thêm mã).
- `eventId`: số nguyên 1..2147483647. `bout`: số trận, **bắt buộc**, truyền dạng chuỗi trên query, tối đa 20 ký tự.
- `eventId` sai khuôn, thiếu `bout`, hoặc `bout` dài quá 20 ký tự → 400 `VALIDATION_ERROR`. Còn lại **luôn trả 200** (FE vẽ
  theo `state`): `bout` giữ dạng chuỗi nên gõ sai ("abc", "-1", số lớn hơn 2147483647) cũng nhận `{ "state": "notfound" }`
  chứ không phải 400. Chỉ chuỗi toàn chữ số mới được tra; hợp lệ mà không có hồ sơ `(eventId, bout)` (hoặc hồ sơ không có
  `match`) cũng là `notfound`. Trùng `bout` (competition đánh số lại khi công bố lại lịch) thì lấy hồ sơ có `updatedAt`
  mới nhất.
- `nopoints` = có hồ sơ (đã `open`) nhưng chưa có phiếu nào `skipped: false`: trận vừa mở, đã hủy mở, hoặc chỉ có ghế bỏ
  phiếu; kèm `match`, không có `rounds`.
- Thiếu hoặc sai token → 401 `UNAUTHORIZED`; admin chưa được gán quyền → 403 `PERMISSION_DENIED` (guard chung của mọi service,
  xem [api-competition.md](api-competition.md) mục 3).

Khuôn trả về (`ScoreLookup`, FE đọc đúng khuôn này):

```ts
type ScoreLine = { tech: number; win: number; pen: number; fin: number };
type JudgeScore = {
  judge: string;
  approved: boolean;
  red: ScoreLine;
  blue: ScoreLine;
};
type ScoreRound = { round: number; judges: JudgeScore[] };
type ScoreMatch = {
  category: string;
  round: string;
  red: string;
  blue: string;
};

type ScoreLookup =
  | { state: 'notfound' }
  | { state: 'nopoints'; match: ScoreMatch }
  | {
      state: 'ok';
      source: 'live' | 'archive';
      match: ScoreMatch;
      rounds: ScoreRound[];
    };
```

Ví dụ (dựng theo code):

```json
{
  "state": "ok",
  "source": "archive",
  "match": {
    "category": "Nam 62kg",
    "round": "Tứ kết",
    "red": "Nguyễn Văn A",
    "blue": "Trần Văn B"
  },
  "rounds": [
    {
      "round": 1,
      "judges": [
        {
          "judge": "J1",
          "approved": true,
          "red": { "tech": 4, "win": 10, "pen": 0, "fin": 0 },
          "blue": { "tech": 2, "win": 9, "pen": 0, "fin": 0 }
        }
      ]
    }
  ]
}
```

Cách map từ hồ sơ Mongo:

| FE                                    | Nguồn trong `match_scores`                                              |
| ------------------------------------- | ----------------------------------------------------------------------- |
| `state: "notfound"`                   | Không có hồ sơ `(eventId, bout)`, hoặc hồ sơ không có `match`           |
| `state: "nopoints"`                   | Có hồ sơ nhưng chưa có phiếu nào `skipped: false` (vừa mở, hoặc đã hủy) |
| `state: "ok"`                         | Có ít nhất một phiếu đã nộp                                             |
| `source`                              | `result` khác `null` → `archive` (trận đã có kết quả); ngược lại `live` |
| `match.category`, `match.round`       | `match.category`, `match.round`                                         |
| `match.red`, `match.blue`             | `match.red.name`, `match.blue.name`                                     |
| `rounds[].round`, `rounds[].judges[]` | Khóa của `rounds` (đổi số, sắp tăng dần) và phiếu của hiệp đó           |
| `judge`, `approved`                   | `seat`, `!skipped`                                                      |
| `tech`, `win`, `pen`, `fin`           | `technical`, `winning`, `minus_point`, `finishes`                       |

### 5.1 Xuất lịch sử điểm của một ngày

```text
GET /api/scoring/admin/events/:eventId/scores/days/:day
```

- Quyền **`MATCH_SCORES_EXPORT`** (kèm `MATCH_SCORES_VIEW`, `SCHEDULES_DAYS`, `MATCHES_LIST`, `EVENTS_LIST`). `eventId`
  1..2147483647, `day` 1..366; sai khuôn → 400 `VALIDATION_ERROR`.
- Trận lấy từ gói ngày của competition (S1, cùng gói laptop sân dùng), theo thứ tự sàn và hàng chờ; lỗi của competition
  (lịch chưa công bố, ngày không có…) trả nguyên mã. Phiếu đọc một lần từ `match_scores` theo id trận; trận chưa có hồ sơ
  thì `result: null`, `rounds: []`.
- Trả `{ eventName, day, date, matches: [{ slot, bout, category, round, red, blue, result, rounds }] }` với `rounds` cùng
  khuôn `ScoreRound` ở trên, `result` cùng khuôn kết quả sân gửi. FE dựng file .xlsx trên trình duyệt.

## 6. Dữ liệu: Mongo `match_scores`

Collection `match_scores` trong `scoring_db`, **mỗi trận một document**:

| Trường                   | Ý nghĩa                                                                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                    | `matchId` của competition (Postgres): một trận một document, không cần khóa ngoại                                                                   |
| `openId`                 | Mã lần mở trận hiện hành; `null` sau khi hủy mở                                                                                                     |
| `eventId`, `bout`        | Id giải, số trận (lấy từ `match`)                                                                                                                   |
| `match`                  | Thông tin trận lấy từ gói ngày: `{ eventId, bout, category, round, red{name,club}, blue{name,club} }`                                               |
| `rounds`                 | Object theo số hiệp: `{ "1": [phiếu J1..], "2": [...] }`. Lưu một hiệp là một `$set` vào `rounds.<số hiệp>`, nên gửi lại thì ghi đè, không nhân đôi |
| `result`                 | Kết quả trận `{ winCorner, resultType, finishRound, finishTime, description }`; `null` = trận chưa chốt                                             |
| `createdAt`, `updatedAt` | Thời điểm tạo, cập nhật                                                                                                                             |

Phiếu một giám định: `{ seat, name, skipped, red, blue }`; mỗi góc có 9 trường điểm thô (mục 2.5).

Index: `{ eventId: 1, bout: 1 }` (không unique, vì `bout` có thể bị đánh số lại). Kết quả chính thức của trận nằm ở
**Postgres `competition_db`** (competition ghi khi nhận E1); `match_scores` chỉ giữ phiếu chi tiết và bản sao kết quả của
sân. **Đợt 3 không dùng Redis**: điểm đang bấm, đồng hồ, trạng thái hiệp nằm ở Redis trên laptop sân (đợt 4).

## 7. Thử nhanh

Script `scripts/scoring-venue-smoke.mjs` đóng vai laptop sân, chỉ gọi HTTP qua gateway. Chạy trong `BE-Jujitsu/` sau khi
bật identity, gateway, competition, scoring (mục 1):

```bash
node scripts/scoring-venue-smoke.mjs                          # in danh sách lệnh
node scripts/scoring-venue-smoke.mjs auth                     # không có khóa: phải nhận 401 VENUE_KEY_INVALID
node scripts/scoring-venue-smoke.mjs package 11 1             # gói ngày
node scripts/scoring-venue-smoke.mjs find 11 1                # trận chờ đấu dùng được (KO = có vòng sau)
node scripts/scoring-venue-smoke.mjs open 11 1 <matchId> <openId>
node scripts/scoring-venue-smoke.mjs round 11 1 <matchId> <openId> <round>
node scripts/scoring-venue-smoke.mjs finish 11 1 <matchId> <openId> RED
node scripts/scoring-venue-smoke.mjs abort <matchId> <openId>
node scripts/scoring-venue-smoke.mjs lookup 11 <bout>         # API tra phiếu (đăng nhập SEED_SUPER_ADMIN_*)
node scripts/scoring-venue-smoke.mjs show <matchId>           # đọc trận ở competition
node scripts/scoring-venue-smoke.mjs broker 11 1 <matchId> <openId>   # đo 503 BROKER_UNAVAILABLE ≤ 6 giây
node scripts/scoring-venue-smoke.mjs demo 11 1                # cả kịch bản
```

- Khóa lấy theo thứ tự: biến môi trường `VENUE_API_KEY` → file ở `VENUE_KEY_FILE` (dòng `VENUE_API_KEY=...`) →
  `apps/scoring/.env`. `API_URL` mặc định `http://localhost:3100/api`; vào production đặt
  `API_URL=https://api.anhpddev.com/api`. Các lệnh `lookup`, `show`, `find` đăng nhập admin bằng
  `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD` ở `apps/identity/.env`.
- `demo` ưu tiên trận KO đủ hai góc có vòng sau (để kiểm người thắng đi tiếp); hết trận như vậy thì lấy trận chờ đấu đủ
  hai góc bất kỳ (chung kết, vòng tròn) và bước `next` in `SKIP`. Kịch bản: kiểm 401 không khóa (`auth`)
  → tải gói ngày (`package`) → mở trận bằng `openId` A (`open`; trận thành "Đang đấu", `fighting`; script nghỉ 20 giây để
  bạn mở màn FE xem) → gửi hiệp 1 bằng mã A → mở lại bằng mã B (`reopen`; phiếu của A bị xóa, `reopen-cleared`) → gửi hiệp
  bằng mã A (`stale`, 409 `STALE_OPEN_ID`) → gửi hiệp 1, 2 bằng mã B → tra phiếu `live` (`lookup-live`) → chốt (`finish`,
  trận `FINISHED`; `next`: người thắng sang trận sau, hoặc `SKIP` khi không có vòng sau) → gửi lại lệnh chốt (`resend`) → gửi kết quả khác
  (`changed-result-rejected`, 409 `RESULT_ALREADY_RECORDED`) → kết quả không đổi (`resend-unchanged`) → tra phiếu
  `archive` (`lookup-archive`). Mỗi bước in `PASS` hoặc `FAIL`.
- **Cảnh báo:** `demo` (và `finish`) **chốt kết quả thật** của một trận trên DB đang nối, không quay lại được. Chỉ chạy với
  giải và ngày đã thống nhất với nhóm; để lại ít nhất 2 trận chờ đấu cho buổi trình bày.

## 8. Điểm trực tiếp cho khán giả (app)

Khán giả xem điểm từng hiệp của một trận, **không cần đăng nhập**. Điểm chỉ đổi khi bàn trọng tài duyệt hoặc sửa một
hiệp, không theo từng lần giám định bấm.

**Trận nào xem được:** trận có trên lịch công khai, tức giải đang hiện, lịch đã công bố và trận đã có sàn. Competition
quyết (lệnh TCP `match.public-check`), scoring nhớ câu trả lời 30 giây. BTC ẩn giải thì tối đa 30 giây sau điểm ngừng
được trả và đẩy.

### 8.1 Lấy điểm hiện tại

```text
GET /api/scoring/public/matches/:id/score
```

`:id` là id trận trong `GET /api/competition/public/events/:id/schedule`. Trả 200:

```json
{
  "matchId": 38,
  "status": "live",
  "match": {
    "bout": 3,
    "category": "Nam 62kg",
    "round": "Tứ kết",
    "red": { "name": "Nguyễn Văn A", "club": "CLB Hà Nội" },
    "blue": { "name": "Trần Văn B", "club": "CLB Huế" }
  },
  "rounds": [
    {
      "round": 1,
      "judges": [
        {
          "judge": "J1",
          "approved": true,
          "red": { "tech": 4, "win": 10, "pen": 0, "fin": 0 },
          "blue": { "tech": 0, "win": 9, "pen": 0, "fin": 0 }
        }
      ]
    }
  ],
  "result": null,
  "updatedAt": "2026-12-24T02:00:00.000Z"
}
```

- `status`: `waiting` (chưa mở ở sân hoặc đã hủy mở), `live` (đang đấu), `finished` (đã chốt ở sân).
- `match`: `null` khi `waiting`; app lấy tên hai góc từ lịch thi đấu.
- `rounds`: cùng khuôn với API tra phiếu (mục 5), tăng dần theo hiệp. `approved: false` là ghế không nộp phiếu. Không có
  tên giám định, chỉ có ghế.
- `result`: `null` khi chưa chốt; đã chốt là `{ winCorner, resultType, finishRound, finishTime }`. Người thắng lấy ở
  `winCorner`, **không** suy từ tổng điểm (luật xử theo đa số giám định).
- Trận BTC nhập kết quả tay trên CMS mà không chấm ở sân thì không có điểm ở đây: vẫn `waiting`.
- Lỗi: 404 `MATCH_NOT_FOUND` (trận không có **hoặc** không công khai, cố ý không phân biệt), 400 `VALIDATION_ERROR` (id
  sai), 503 `COMPETITION_UNAVAILABLE` / `COMPETITION_CIRCUIT_OPEN`, 504 `COMPETITION_TIMEOUT` (chưa hỏi được, thử lại).

### 8.2 Nhận điểm mới qua Socket.IO

Nối tới tên miền của gateway, đường `/api/scoring/socket.io`, **chỉ transport `websocket`**:

```ts
const socket = io('https://api.anhpddev.com', {
  path: '/api/scoring/socket.io',
  transports: ['websocket'],
});
socket.on('connect', () => {
  socket.emit('watch', { matchId: 38 }, (ack) => {
    // { ok: true, score } | { ok: false, code }
  });
});
socket.on('score', (score) => {}); // cùng khuôn mục 8.1
socket.on('hidden', ({ matchId }) => {}); // giải vừa bị ẩn
```

- **Gọi `watch` trong mỗi lần `connect`**, kể cả lần nối lại: server không nhớ máy đã ngắt. Ack trả luôn điểm hiện tại
  nên không bỏ sót hiệp nào trong lúc mất mạng.
- Mỗi máy xem một trận; `watch` trận khác thì tự rời trận cũ.
- `score` luôn là **trọn bảng điểm**, thay thẳng bản đang hiện. Bỏ bản có `updatedAt` cũ hơn bản đang hiện: response của
  API, ack và `score` có thể tới lệch thứ tự.
- Mã lỗi của ack: `MATCH_NOT_FOUND` (không có hoặc không công khai, đừng thử lại), `SCORE_UNAVAILABLE` (thử lại sau),
  `COMMAND_INVALID` (`matchId` không phải số nguyên dương), `WATCH_REPLACED` (máy đó đã chuyển sang trận khác, bỏ qua).
- Lúc đẩy mà competition hoặc Mongo lỗi thì scoring tự thử lại (1 giây, gấp đôi dần, tối đa 10 giây) khi còn người xem.
- Phòng nằm trong bộ nhớ của scoring: chỉ đúng khi chạy **một** bản. Chạy nhiều bản thì phải thêm Redis adapter.
