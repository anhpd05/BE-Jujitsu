# API competition cho FE ghép

Tài liệu cho người làm `BaseWeb-Jujitsu` nối các màn **CLB, VĐV, loại hình, giải đấu, hạng mục (nội dung), đăng ký, sơ đồ,
trận, lịch theo sàn** vào BE thật thay cho mock. Ví dụ của route đọc (GET) trong file này lấy từ BE đang chạy (ví dụ mới
lấy ngày 09/12/2026, đã cắt bớt cho gọn); ví dụ của route ghi (POST, PUT) dựng theo code, ghi rõ ở từng chỗ. Swagger của BE để tra thêm:
`http://localhost:3100/api/docs` → chọn **competition** (bấm **Authorize**, dán access token).

Phạm vi BE: CLB, VĐV, loại hình, giải đấu, hạng mục, đăng ký (nhập, duyệt, từ chối, loại, gỡ), sơ đồ thi đấu (bốc
thăm, bốc lại, xếp tay, công bố), trận và ghi kết quả chính thức, lịch theo sàn (nháp, chốt), trang kết quả của BTC, và
route công khai cho fan (giải, hạng mục, lịch, sơ đồ, kết quả, trang chủ app). BE còn có cân, huy chương và điều chỉnh huy chương,
trọng tài, trọng tài của giải, phân công trọng tài, video, nhánh PRO, tải ảnh lên Cloudinary; file này không mô tả các
phần đó, tra Swagger.

## 1. Bật BE thật ở máy dev

1. Chạy BE trong `BE-Jujitsu/` (cần Tailscale, `.env` của identity, gateway, competition đã điền):

   ```bash
   npx nx run-many -t serve -p identity gateway competition
   ```

   Gateway nghe `http://localhost:3100`. Kiểm: `http://localhost:3100/api/competition/health` trả `{"status":"ok",...}`.

2. FE: tạo `.env.development.local` (đã gitignore), rồi chạy lại `npm run dev` (rewrites chỉ đọc lúc khởi động):

   ```env
   NEXT_PUBLIC_API_URL=
   NEXT_PUBLIC_REAL_SERVICES=identity,competition/admin
   DEV_API_PROXY_TARGET=http://localhost:3100
   ```

   `competition/admin` nghĩa là mọi đường dẫn `/admin/...` của competition (gồm đăng ký, sơ đồ, trận, lịch) đi BE thật, còn
   lại (cân, dashboard, huy chương, xuất sơ đồ...) vẫn mock. Mọi route `/public/...` (giải, hạng mục, lịch, kết quả,
   sơ đồ) FE đã luôn gọi BE thật (`ALWAYS_REAL_PATHS` trong `src/lib/http/custom.axios.ts`).

3. Đăng nhập CMS bằng tài khoản **SUPER_ADMIN** (xem `SEED_SUPER_ADMIN_*` trong `apps/identity/.env`). Tài khoản role
   khác chỉ vào được các route role đó được gán quyền (mục 3).

## 2. Quy ước chung

| Mục                 | Quy ước                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Địa chỉ             | `/api/competition/...` qua gateway (máy dev `http://localhost:3100`)                                                                                                                                                    |
| Xác thực            | Header `Authorization: Bearer <access_token>` cho mọi route `/admin/...` (lấy từ `POST /api/identity/admin/auth/login`, sống 15 phút, FE đã có sẵn cơ chế refresh). Route `/public/...` không cần token                 |
| Tên trường          | **snake_case** (`short_name`, `club_id`...), khác mock FE là camelCase                                                                                                                                                  |
| Id                  | **Số nguyên** (`1`, `42`) cho CLB, VĐV, loại hình, giải, hạng mục. Mock FE đang dùng chuỗi `"EV01"`, `"c1"` cho giải và hạng mục: đổi sang `number`                                                                     |
| Thời gian           | Response là ISO 8601 UTC, vd. `2027-03-14T01:00:00.000Z`. Khi gửi lên **nên kèm múi giờ** (`2027-03-14T08:00:00+07:00`); thiếu múi giờ thì server hiểu theo giờ máy chủ. Ngày sinh là chuỗi `YYYY-MM-DD` (không có giờ) |
| Phân trang          | Chỉ danh sách lớn (VĐV, giải đấu): `?page=1&limit=20` (limit tối đa 100) → `{ items, total, page, limit }`. Danh sách nhỏ (CLB, loại hình, hạng mục) trả **mảng**, không phân trang                                     |
| Sửa                 | `PATCH` chỉ gửi trường cần đổi (khác `PUT` của mock). Body rỗng → 400 `EMPTY_UPDATE`. Trường lạ → 400                                                                                                                   |
| Xóa                 | **Xóa mềm** (ẩn khỏi mọi danh sách, tên và mã dùng lại được). Thành công trả `204`, không body                                                                                                                          |
| Tạo                 | Route tạo đối tượng trả `201` kèm đối tượng vừa tạo (không còn chỉ trả id như mock). Route thao tác (bốc thăm, duyệt, khóa, công bố...) trả `200` hoặc `204`, ghi ở từng route                                          |
| Trường chữ tùy chọn | Không gửi thì BE lưu chuỗi rỗng `""`, không phải `null`. Chỉ vài trường được `null` (ghi rõ ở từng route)                                                                                                               |

### Lỗi

Mọi lỗi có dạng `{ "message": ..., "error": "...", "statusCode": ... }`.

```json
{ "message": "EVENT_HAS_CATEGORIES", "error": "Conflict", "statusCode": 409 }
```

- Lỗi nghiệp vụ: `message` là **mã lỗi chữ hoa** (bảng ở mục 6). FE tự đổi sang câu tiếng Việt.
- Lỗi dữ liệu gửi lên (400): `message` là **mảng câu tiếng Anh** của class-validator, vd.
  `["name must be longer than or equal to 1 characters", "name must be a string"]`. FE đã có quy tắc đổi mảng này sang
  câu mặc định; muốn hiện đúng trường thì tự đọc mảng.
- `401 UNAUTHORIZED` (thiếu hoặc sai token), `403 FORBIDDEN` (token fan vào route admin), `403 PERMISSION_DENIED` (admin
  chưa được gán quyền của route này).

## 3. Phân quyền

Mỗi route admin cần một **mã quyền**; SUPER_ADMIN qua hết. Quyền nằm trong danh mục chung
`libs/contracts/src/lib/permissions.ts`, identity ghi vào bảng `permissions` mỗi lần khởi động nên màn phân quyền của CMS
(`GET /api/identity/admin/permissions`, mục `app_service = "competition"`) tự thấy đủ 67 quyền dưới đây. Gán cho role:
`PUT /api/identity/admin/roles/:id/permissions` với `{ "permission_ids": [..] }`. Chọn quyền nào thì phải chọn kèm các
quyền ở cột "Cần kèm": thiếu thì identity trả `400 PERMISSION_DEPENDENCY_MISSING` (kèm danh sách quyền thiếu trong trường
`missing`) và role giữ nguyên.

| Code                            | Method | Path (sau `/api/competition`)                          | Cần kèm                                                                                                                                      |
| ------------------------------- | ------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLUBS_LIST`                    | GET    | `/admin/clubs`                                         | —                                                                                                                                            |
| `CLUBS_CREATE`                  | POST   | `/admin/clubs`                                         | `CLUBS_LIST`                                                                                                                                 |
| `CLUBS_UPDATE`                  | PATCH  | `/admin/clubs/:id`                                     | `CLUBS_LIST`                                                                                                                                 |
| `CLUBS_DELETE`                  | DELETE | `/admin/clubs/:id`                                     | `CLUBS_LIST`                                                                                                                                 |
| `ATHLETES_LIST`                 | GET    | `/admin/athletes`                                      | —                                                                                                                                            |
| `ATHLETES_DETAIL`               | GET    | `/admin/athletes/:id`                                  | `ATHLETES_LIST`                                                                                                                              |
| `ATHLETES_CREATE`               | POST   | `/admin/athletes`                                      | `ATHLETES_LIST`, `CLUBS_LIST`                                                                                                                |
| `ATHLETES_UPDATE`               | PATCH  | `/admin/athletes/:id`                                  | `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                                                           |
| `ATHLETES_DELETE`               | DELETE | `/admin/athletes/:id`                                  | `ATHLETES_LIST`                                                                                                                              |
| `DISCIPLINES_LIST`              | GET    | `/admin/disciplines`                                   | —                                                                                                                                            |
| `DISCIPLINES_CREATE`            | POST   | `/admin/disciplines`                                   | `DISCIPLINES_LIST`                                                                                                                           |
| `DISCIPLINES_UPDATE`            | PATCH  | `/admin/disciplines/:id`                               | `DISCIPLINES_LIST`                                                                                                                           |
| `DISCIPLINES_DELETE`            | DELETE | `/admin/disciplines/:id`                               | `DISCIPLINES_LIST`                                                                                                                           |
| `EVENTS_LIST`                   | GET    | `/admin/events`                                        | —                                                                                                                                            |
| `EVENTS_DETAIL`                 | GET    | `/admin/events/:id`                                    | `EVENTS_LIST`                                                                                                                                |
| `EVENTS_CREATE`                 | POST   | `/admin/events`                                        | `EVENTS_LIST`                                                                                                                                |
| `EVENTS_UPDATE`                 | PATCH  | `/admin/events/:id`                                    | `EVENTS_LIST`, `EVENTS_DETAIL`                                                                                                               |
| `EVENTS_DELETE`                 | DELETE | `/admin/events/:id`                                    | `EVENTS_LIST`                                                                                                                                |
| `CATEGORIES_LIST`               | GET    | `/admin/events/:eventId/categories`                    | `EVENTS_LIST`                                                                                                                                |
| `CATEGORIES_CREATE`             | POST   | `/admin/events/:eventId/categories/bulk`               | `CATEGORIES_LIST`, `EVENTS_LIST`, `DISCIPLINES_LIST`                                                                                         |
| `CATEGORIES_DETAIL`             | GET    | `/admin/categories/:id`                                | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `CATEGORIES_UPDATE`             | PATCH  | `/admin/categories/:id`                                | `CATEGORIES_LIST`, `EVENTS_LIST`, `CATEGORIES_DETAIL`, `DISCIPLINES_LIST`                                                                    |
| `CATEGORIES_DELETE`             | DELETE | `/admin/categories/:id`                                | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `CATEGORIES_LOCK`               | POST   | `/admin/categories/:id/lock`                           | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `CATEGORIES_UNLOCK`             | POST   | `/admin/categories/:id/unlock`                         | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `REGISTRATIONS_LIST`            | GET    | `/admin/events/:eventId/registrations`                 | `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                                            |
| `REGISTRATIONS_CLUB_LIST`       | GET    | `/admin/events/:eventId/clubs/:clubId/registrations`   | `EVENTS_LIST`, `CLUBS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                              |
| `REGISTRATIONS_CLUB_ATHLETES`   | GET    | `/admin/events/:eventId/clubs/:clubId/athlete-entries` | `EVENTS_LIST`, `CLUBS_LIST`                                                                                                                  |
| `REGISTRATIONS_CREATE`          | POST   | `/admin/events/:eventId/registrations/individual`      | `REGISTRATIONS_CLUB_LIST`, `REGISTRATIONS_CLUB_ATHLETES`, `EVENTS_LIST`, `CLUBS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`, `CATEGORIES_LIST` |
| `REGISTRATIONS_CREATE_TEAM`     | POST   | `/admin/events/:eventId/registrations/team`            | `REGISTRATIONS_CLUB_LIST`, `REGISTRATIONS_CLUB_ATHLETES`, `EVENTS_LIST`, `CLUBS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`, `CATEGORIES_LIST` |
| `REGISTRATIONS_CANCEL`          | DELETE | `/admin/registrations/:id/cancel`                      | `REGISTRATIONS_CLUB_LIST`, `EVENTS_LIST`, `CLUBS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                   |
| `REGISTRATIONS_APPROVE`         | POST   | `/admin/registrations/:id/approve`                     | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                      |
| `REGISTRATIONS_APPROVE_ALL`     | POST   | `/admin/events/:eventId/registrations/approve-all`     | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                      |
| `REGISTRATIONS_REJECT`          | POST   | `/admin/registrations/:id/reject`                      | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                      |
| `REGISTRATIONS_DISQUALIFY`      | POST   | `/admin/registrations/:id/disqualify`                  | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                      |
| `REGISTRATIONS_DELETE`          | DELETE | `/admin/registrations/:id`                             | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`                                                                      |
| `REGISTRATIONS_UPDATE_SNAPSHOT` | PATCH  | `/admin/registrations/:id/snapshot`                    | `REGISTRATIONS_LIST`, `EVENTS_LIST`, `ATHLETES_LIST`, `ATHLETES_DETAIL`, `ATHLETES_UPDATE`                                                   |
| `BRACKETS_DETAIL`               | GET    | `/admin/categories/:id/bracket`                        | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `BRACKETS_SETUP`                | GET    | `/admin/categories/:id/bracket/setup`                  | `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                                             |
| `BRACKETS_CREATE`               | POST   | `/admin/categories/:id/bracket`                        | `BRACKETS_DETAIL`, `BRACKETS_SETUP`, `CATEGORIES_LIST`, `EVENTS_LIST`                                                                        |
| `BRACKETS_REDRAW`               | POST   | `/admin/categories/:id/bracket/redraw`                 | `BRACKETS_DETAIL`, `BRACKETS_PUBLISH`, `CATEGORIES_LIST`, `EVENTS_LIST`                                                                      |
| `BRACKETS_PUBLISH`              | POST   | `/admin/categories/:id/bracket/publish`                | `BRACKETS_DETAIL`, `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                          |
| `BRACKETS_UPDATE_SLOTS`         | PUT    | `/admin/categories/:id/bracket/slots`                  | `BRACKETS_DETAIL`, `BRACKETS_SETUP`, `CATEGORIES_LIST`, `EVENTS_LIST`                                                                        |
| `BRACKETS_SWAP_CORNERS`         | PUT    | `/admin/categories/:id/bracket/corners`                | `BRACKETS_DETAIL`, `CATEGORIES_LIST`, `EVENTS_LIST`                                                                                          |
| `MATCHES_LIST`                  | GET    | `/admin/events/:eventId/matches`                       | `EVENTS_LIST`                                                                                                                                |
| `MATCHES_DETAIL`                | GET    | `/admin/matches/:id`                                   | `MATCHES_LIST`, `EVENTS_LIST`                                                                                                                |
| `MATCHES_RECORD_RESULT`         | PUT    | `/admin/matches/:id/result`                            | `MATCHES_LIST`, `MATCHES_DETAIL`, `EVENTS_LIST`                                                                                              |
| `RESULTS_LIST`                  | GET    | `/admin/events/:eventId/results`                       | `EVENTS_LIST`, `MATCHES_LIST`                                                                                                                |
| `SCHEDULES_DETAIL`              | GET    | `/admin/events/:eventId/schedule`                      | `EVENTS_LIST`, `MATCHES_LIST`                                                                                                                |
| `SCHEDULES_UPDATE`              | PUT    | `/admin/events/:eventId/schedule`                      | `SCHEDULES_DETAIL`, `EVENTS_LIST`, `MATCHES_LIST`                                                                                            |
| `SCHEDULES_PUBLISH`             | POST   | `/admin/events/:eventId/schedule/publish`              | `SCHEDULES_DETAIL`, `SCHEDULES_UPDATE`, `EVENTS_LIST`, `MATCHES_LIST`                                                                        |
| `SCHEDULES_DAYS`                | GET    | `/admin/events/:eventId/days`                          | `EVENTS_LIST`                                                                                                                                |
| `REFEREES_LIST`                 | GET    | `/admin/referees`                                      | —                                                                                                                                            |
| `REFEREES_DETAIL`               | GET    | `/admin/referees/:id`                                  | `REFEREES_LIST`                                                                                                                              |
| `REFEREES_CREATE`               | POST   | `/admin/referees`                                      | `REFEREES_LIST`, `CLUBS_LIST`                                                                                                                |
| `REFEREES_UPDATE`               | PATCH  | `/admin/referees/:id`                                  | `REFEREES_LIST`, `REFEREES_DETAIL`, `CLUBS_LIST`                                                                                             |
| `REFEREES_DELETE`               | DELETE | `/admin/referees/:id`                                  | `REFEREES_LIST`                                                                                                                              |
| `EVENT_REFEREES_LIST`           | GET    | `/admin/events/:eventId/referees`                      | `EVENTS_LIST`                                                                                                                                |
| `EVENT_REFEREES_CANDIDATES`     | GET    | `/admin/events/:eventId/referee-candidates`            | `EVENT_REFEREES_LIST`, `REFEREES_LIST`, `EVENTS_LIST`                                                                                        |
| `EVENT_REFEREES_ADD`            | POST   | `/admin/events/:eventId/referees`                      | `EVENT_REFEREES_LIST`, `EVENT_REFEREES_CANDIDATES`, `REFEREES_LIST`, `EVENTS_LIST`                                                           |
| `EVENT_REFEREES_UPDATE`         | PATCH  | `/admin/event-referees/:id`                            | `EVENT_REFEREES_LIST`, `EVENTS_LIST`, `CLUBS_LIST`                                                                                           |
| `EVENT_REFEREES_ACCEPT_UNIT`    | POST   | `/admin/event-referees/:id/accept-unit`                | `EVENT_REFEREES_LIST`, `EVENTS_LIST`                                                                                                         |
| `EVENT_REFEREES_REMOVE`         | DELETE | `/admin/event-referees/:id`                            | `EVENT_REFEREES_LIST`, `EVENTS_LIST`                                                                                                         |
| `VIDEOS_LIST`                   | GET    | `/admin/videos`                                        | —                                                                                                                                            |
| `VIDEOS_METADATA`               | GET    | `/admin/videos/metadata`                               | `VIDEOS_LIST`                                                                                                                                |
| `VIDEOS_CREATE`                 | POST   | `/admin/videos`                                        | `VIDEOS_LIST`                                                                                                                                |
| `VIDEOS_UPDATE`                 | PATCH  | `/admin/videos/:id`                                    | `VIDEOS_LIST`                                                                                                                                |
| `VIDEOS_DELETE`                 | DELETE | `/admin/videos/:id`                                    | `VIDEOS_LIST`                                                                                                                                |
| `BANNERS_LIST`                  | GET    | `/admin/banners`                                       | —                                                                                                                                            |
| `BANNERS_CREATE`                | POST   | `/admin/banners`                                       | `BANNERS_LIST`                                                                                                                               |
| `BANNERS_UPDATE`                | PATCH  | `/admin/banners/:id`                                   | `BANNERS_LIST`                                                                                                                               |
| `BANNERS_DELETE`                | DELETE | `/admin/banners/:id`                                   | `BANNERS_LIST`                                                                                                                               |

Các quyền `REFEREES_*`, `EVENT_REFEREES_*`, `VIDEOS_*` thuộc phần trọng tài và video, file này chưa mô tả route của chúng.

FE chỉ ẩn/hiện nút theo quyền là việc của FE; BE luôn kiểm lại ở mỗi request. Quyền của admin nằm trong access token
(`perms`), nên đổi quyền xong admin phải đăng nhập lại hoặc chờ làm mới token mới thấy.

**Việc của FE:** BE không sửa code FE. Khi làm màn phân quyền hoặc ẩn/hiện nút theo quyền, copy các mã mới (`REGISTRATIONS_*`,
`BRACKETS_*`, `MATCHES_*`, `SCHEDULES_*` và các mã khác ở bảng trên mà FE chưa có) vào `BaseWeb-Jujitsu/src/lib/permissions.ts`.

## 4. Endpoint admin

Các ví dụ response trong mục này lấy từ giải 10, 11 (giải thử, đã xoá ngày 10/12/2026, xem mục 10): chỉ để xem dạng dữ
liệu, id và tên trong ví dụ không còn trên DB.

### 4.1 CLB (`/admin/clubs`)

FE mock gọi CLB là "unit" (`/units`); BE gọi là **club**.

**`GET /admin/clubs`** → mảng, sắp theo tên A→Z, không phân trang.

```json
[
  {
    "id": 1,
    "name": "CLB Thử Nghiệm 08213",
    "short_name": "TN08213",
    "city": "Hà Nội",
    "contact_name": "Nguyễn Văn Thử",
    "contact_phone": "0900000000",
    "email": "clbthunghiem@gmail.com",
    "color": "#3A3A40",
    "active_athletes": 1,
    "created_at": "2026-11-24T03:25:39.196Z",
    "updated_at": "2026-11-24T07:09:01.935Z"
  }
]
```

`active_athletes` = số VĐV đang hoạt động (chưa xóa, `is_active = true`). `color` BE tự đặt `#3A3A40`, chưa có ô nhập.

**`POST /admin/clubs`** (201) — chỉ `name` bắt buộc.

| Trường          | Kiểu         | Ghi chú                                                            |
| --------------- | ------------ | ------------------------------------------------------------------ |
| `name`          | string 1–255 | Bắt buộc                                                           |
| `short_name`    | string ≤ 32  | Không trùng CLB khác (không phân biệt hoa thường); `""` là chưa có |
| `city`          | string ≤ 100 |                                                                    |
| `contact_name`  | string ≤ 100 |                                                                    |
| `contact_phone` | string ≤ 20  |                                                                    |
| `email`         | string       | Rỗng `""` hoặc đúng định dạng email                                |

**`PATCH /admin/clubs/:id`** — cùng các trường, tất cả tùy chọn; trả CLB sau khi sửa (cùng dạng như trên).

**`DELETE /admin/clubs/:id`** → 204. Lỗi: `404 CLUB_NOT_FOUND`; `409 CLUB_IN_USE` khi CLB còn VĐV chưa xóa.

Lỗi khác: `409 CLUB_SHORT_NAME_EXISTS` (thêm, sửa).

### 4.2 VĐV (`/admin/athletes`)

**`GET /admin/athletes`** → phân trang, mới tạo trước.

| Query           | Ghi chú                                                   |
| --------------- | --------------------------------------------------------- |
| `page`, `limit` | Mặc định 1 và 20; `limit` tối đa 100                      |
| `club_id`       | Chỉ VĐV của CLB này (thay cho `unitId` của mock)          |
| `search`        | Tìm trong họ tên hoặc số CCCD, không phân biệt hoa thường |
| `is_active`     | `true` hoặc `false`                                       |

```json
{
  "items": [
    {
      "id": 3,
      "club_id": 4,
      "club_name": "CLB Thử Nghiệm 64910",
      "full_name": "Trần Thị Thử",
      "gender": "F",
      "dob": null,
      "cccd": "001264910",
      "cccd_front_url": null,
      "cccd_back_url": null,
      "avatar_url": "https://example.vn/a.jpg",
      "is_active": true,
      "created_at": "2026-11-24T07:58:18.811Z",
      "updated_at": "2026-11-24T07:58:20.567Z"
    }
  ],
  "total": 2,
  "page": 1,
  "limit": 1
}
```

Mock `listAthletes()` trả **toàn bộ** một lần. Màn VĐV hiện chưa phân trang nên cần lặp `page` cho tới khi đủ `total`
(mỗi lần `limit=100`), hoặc sửa màn sang phân trang.

**`GET /admin/athletes/:id`** → một VĐV (cùng dạng một phần tử `items`). `404 ATHLETE_NOT_FOUND`.

**`POST /admin/athletes`** (201):

| Trường                                          | Kiểu                       | Ghi chú                                                                       |
| ----------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------- |
| `club_id`                                       | số                         | Bắt buộc; **không đổi được sau khi tạo**. CLB không có → `404 CLUB_NOT_FOUND` |
| `full_name`                                     | string 1–255               | Bắt buộc (BE bỏ khoảng trắng hai đầu)                                         |
| `gender`                                        | `"M"` hoặc `"F"`           | Bắt buộc                                                                      |
| `dob`                                           | `"YYYY-MM-DD"` hoặc `null` | Ngày có thật, từ 1900 đến hôm nay                                             |
| `cccd`                                          | string ≤ 20                | Không kiểm định dạng, không unique                                            |
| `cccd_front_url`, `cccd_back_url`, `avatar_url` | string ≤ 500 hoặc `null`   | Chỉ lưu đường dẫn ảnh (xem mục 7)                                             |
| `is_active`                                     | boolean                    | Mặc định `true`                                                               |

**`PATCH /admin/athletes/:id`** — các trường như trên **trừ `club_id`** (gửi `club_id` → 400); `null` hợp lệ với `dob` và
3 trường ảnh (xóa giá trị). Trả VĐV sau khi sửa.

**`DELETE /admin/athletes/:id`** → 204. `404 ATHLETE_NOT_FOUND`; `409 ATHLETE_IN_USE` khi VĐV còn hồ sơ đăng ký giải chưa
xóa (cá nhân hoặc thành viên đội; hồ sơ BTC đã gỡ hoặc hủy không tính). FE đã có sẵn câu "chuyển sang Ngừng hoạt động".

### 4.3 Loại hình thi đấu (`/admin/disciplines`)

Là "loại hình" (Ne-Waza, Fighting, Duo System) ở FE, dùng chung mọi giải.

**`GET /admin/disciplines`** → mảng, sắp theo `display_order` rồi id; `?is_active=true|false` để lọc.

```json
[
  {
    "id": 11,
    "code": "SMOKE1796792048991",
    "name": "Thử Nghiệm Đợt 1 1796792048991 Loại hình",
    "short_code": "",
    "description": "",
    "display_order": 0,
    "is_active": true,
    "round_count": 2,
    "round_seconds": 180,
    "used_by": 2,
    "created_at": "2026-12-09T04:54:10.046Z",
    "updated_at": "2026-12-09T04:54:10.046Z"
  }
]
```

`used_by` = số hạng mục chưa xóa đang dùng loại hình (ở mọi giải). `round_count` (số hiệp) và `round_seconds` (số giây mỗi
hiệp) là cấu hình hiệp của loại hình, để màn chấm điểm chạy đồng hồ.

**`POST /admin/disciplines`** (201): `code` (1–50, **bắt buộc**, BE lưu chữ hoa), `name` (1–100, **bắt buộc**), `short_code`
(≤ 10, chữ hoa), `description`, `display_order` (0–9999, mặc định 0, nhỏ đứng trước), `round_count` (số nguyên 1–5, mặc
định 2), `round_seconds` (số nguyên 30–900, mặc định 180), `is_active` (mặc định `true`).

**`PATCH /admin/disciplines/:id`** — cùng trường, tùy chọn; bật/tắt bằng `{ "is_active": false }` (thay cho
`setDisciplineActive`). Loại hình đang tắt không chọn được khi tạo hạng mục mới, hạng mục cũ vẫn giữ.

**`DELETE /admin/disciplines/:id`** → 204. `409 DISCIPLINE_IN_USE` khi `used_by > 0` (nên tắt thay vì xóa).

Lỗi khác: `404 DISCIPLINE_NOT_FOUND`, `409 DISCIPLINE_CODE_EXISTS`.

### 4.4 Giải đấu (`/admin/events`)

**`GET /admin/events`** → phân trang, **bắt đầu muộn nhất trước**, gồm cả giải đang ẩn.

| Query           | Ghi chú                         |
| --------------- | ------------------------------- |
| `page`, `limit` | Mặc định 1 và 20                |
| `search`        | Tìm trong tên giải              |
| `status`        | `UPCOMING`, `LIVE` hoặc `ENDED` |
| `is_public`     | `true` hoặc `false`             |

```json
{
  "items": [
    {
      "id": 1,
      "name": "Giải Thử Nghiệm 64910",
      "start_time": "2027-03-14T01:00:00.000Z",
      "location_name": "Nhà thi đấu Phú Thọ",
      "location_address": "1 Lữ Gia, Q11",
      "poster_url": null,
      "status": "UPCOMING",
      "registration_open_at": "2027-01-10T01:00:00.000Z",
      "registration_close_at": "2027-03-10T16:59:00.000Z",
      "category_count": 3,
      "schedule_published_at": null,
      "is_public": true,
      "created_at": "2026-11-24T07:58:23.889Z",
      "updated_at": "2026-11-24T07:58:26.324Z"
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 1
}
```

Mock không có "chi tiết một giải" (FE tìm trong danh sách); BE có `GET /admin/events/:id` cùng dạng một phần tử.

`schedule_published_at`: lúc BTC công bố lịch thi đấu gần nhất (ISO), `null` = chưa công bố lần nào. BE tự ghi khi gọi
`POST /admin/events/:eventId/schedule/publish` (mục 4.9), không sửa được bằng `PATCH`. Bản công khai (mục 5) cũng có trường
này.

**`POST /admin/events`** (201):

| Trường                                          | Kiểu                                   | Ghi chú                                                                                |
| ----------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| `name`                                          | string 1–255                           | Bắt buộc; không trùng giải chưa xóa → `409 EVENT_NAME_EXISTS`                          |
| `start_time`                                    | ISO 8601                               | Bắt buộc                                                                               |
| `location_name`                                 | string ≤ 255                           |                                                                                        |
| `location_address`                              | string                                 |                                                                                        |
| `poster_url`                                    | string ≤ 500 hoặc `null`               | Chỉ lưu đường dẫn (xem mục 7)                                                          |
| `status`                                        | `UPCOMING` (mặc định), `LIVE`, `ENDED` | BTC tự đổi, không tự tính theo ngày                                                    |
| `is_public`                                     | boolean                                | Mặc định `true`; `false` = ẩn khỏi trang công khai                                     |
| `registration_open_at`, `registration_close_at` | ISO 8601 hoặc `null`                   | `null` = không giới hạn. Đóng phải **sau** mở, sai → `400 REGISTRATION_WINDOW_INVALID` |

**`PATCH /admin/events/:id`** — cùng trường, tùy chọn. Thay cho 3 hàm của mock:

| Mock                                | BE                                               |
| ----------------------------------- | ------------------------------------------------ |
| `endEvent` (`POST /events/:id/end`) | `PATCH { "status": "ENDED" }`                    |
| `setHiddenFromPublic(id, hidden)`   | `PATCH { "is_public": !hidden }` (**đảo nghĩa**) |
| `saveEvent` sửa                     | `PATCH` các trường cần đổi                       |

Chỉ gửi một mốc đăng ký thì BE so với mốc kia đang lưu. Trả giải sau khi sửa.

**`DELETE /admin/events/:id`** → 204. `409 EVENT_HAS_CATEGORIES` khi còn hạng mục (xóa hạng mục trước); mock thì xóa không
chặn gì. `404 EVENT_NOT_FOUND`.

### 4.5 Hạng mục / nội dung (`/admin/events/:eventId/categories`, `/admin/categories/:id`)

Hạng mục = loại hình × giới tính × hạng cân × lứa tuổi của **một giải**. BE **chưa** có tạo từng cái một: chỉ tạo hàng loạt
(giống mock).

**`GET /admin/events/:eventId/categories`** → mảng, **đã sắp sẵn**: thứ tự loại hình, nam → nữ → hỗn hợp, tuổi (không
giới hạn tuổi cuối), hạng cân **theo số** (45 trước 100). Không phân trang. `404 EVENT_NOT_FOUND`.

```json
[
  {
    "id": 44,
    "event_id": 11,
    "name": "Thử Nghiệm Đợt 1 1796792048991 KO Nam -70kg",
    "code": "",
    "discipline_id": 11,
    "discipline_name": "Thử Nghiệm Đợt 1 1796792048991 Loại hình",
    "weight_class": "70",
    "gender": "M",
    "age_min": 18,
    "age_max": null,
    "age_group": "O18",
    "type": "INDIVIDUAL",
    "bracket_type": "SINGLE_ELIMINATION",
    "max_participants": null,
    "is_locked": true,
    "bracket": "published",
    "created_at": "2026-12-09T04:54:10.248Z",
    "updated_at": "2026-12-09T04:54:13.890Z",
    "total": 6,
    "approved": 6,
    "pending": 0,
    "progress": "live"
  }
]
```

- `weight_class`: chuỗi `"60"`, `"+94"`, `"62.5"`; `null` = không chia cân (vd. Duo). Số `kg` của mock = `parseFloat(weight_class)`.
- `gender`: `"M"`, `"F"`, `null` (hỗn hợp). `type`: `INDIVIDUAL` | `TEAM`. `bracket_type`: `SINGLE_ELIMINATION` | `ROUND_ROBIN`.
- `age_group`: `U14` (≤ 13), `U16` (14–15), `U18` (16–17), `O18` (≥ 18), `Mọi lứa` (không giới hạn), còn lại `12–15 tuổi`.
- `bracket`: trạng thái sơ đồ, chữ thường: `none` (chưa bốc thăm), `draft` (đã bốc, chỉ BTC thấy), `published` (đã công
  bố). Có trong mọi response trả hạng mục (danh sách, chi tiết, PATCH, lock/unlock, cả route công khai).
- `total`, `approved`, `pending` (**chỉ ở danh sách admin này**): số hồ sơ đăng ký của hạng mục, đếm hồ sơ cá nhân và
  hồ sơ trưởng đội chưa xóa (không đếm riêng thành viên đội, không đếm hồ sơ đã gỡ hoặc hủy). `approved` = `CONFIRMED`,
  `pending` = `PENDING`; hồ sơ `DISQUALIFIED` chỉ nằm trong `total`.
- `progress` (danh sách admin và chi tiết admin): `none` | `live` | `finished`, tính từ các trận không phải BYE.
  `none` khi sơ đồ chưa công bố hoặc chưa trận nào bắt đầu; `finished` khi mọi trận đã xong; còn lại `live`.

**`GET /admin/categories/:id`** → một hạng mục (cùng dạng, thêm `progress`, không có `total`, `approved`, `pending`). `404 CATEGORY_NOT_FOUND`.

**`POST /admin/events/:eventId/categories/bulk`** (201) — thay `createCategories`:

```json
{
  "discipline_id": 1,
  "gender": "M",
  "age_min": 18,
  "age_max": null,
  "type": "INDIVIDUAL",
  "bracket_type": "SINGLE_ELIMINATION",
  "rows": [
    { "weight_class": "60", "name": "Ne-Waza Nam 60kg O18", "code": "NWM60" },
    { "weight_class": "66", "name": "Ne-Waza Nam 66kg O18", "code": "NWM66" }
  ]
}
```

- Phần chung của cả lô: `discipline_id` (bắt buộc, loại hình phải đang bật), `gender` (`M`, `F`, `null` = hỗn hợp), `age_min`,
  `age_max` (0–120, `null` = không giới hạn, min ≤ max), `type` (mặc định `INDIVIDUAL`), `bracket_type` (mặc định
  `SINGLE_ELIMINATION`), `max_participants` (tùy chọn; hiện chỉ lưu, chưa chặn đăng ký).
- `rows`: 1–100 dòng, mỗi dòng `name` (bắt buộc, BE **không** tự ghép tên: FE ghép như mock), `weight_class` (tùy chọn,
  số có thể có `+`), `code` (tùy chọn).
- Wizard của FE chọn giới `"X"` (đồng đội, hỗn hợp): gửi `gender: null` **và** `type: "TEAM"`.

Response `{ created, failed }`. Dòng trùng tên (không phân biệt hoa thường, với hạng mục có sẵn **hoặc** dòng trước trong
cùng lô) vào `failed`, các dòng khác vẫn tạo:

```json
{
  "created": 0,
  "failed": [
    {
      "weight_class": "70",
      "name": "Ne-Waza Nam 45kg O18 64910",
      "reason": "CATEGORY_NAME_EXISTS"
    }
  ]
}
```

(`reason` là mã lỗi; mock trả câu chữ. Trường `kg` của mock đổi thành `weight_class`.)
Lỗi cả lô: `404 EVENT_NOT_FOUND`, `404 DISCIPLINE_NOT_FOUND`, `400 DISCIPLINE_INACTIVE`, `400 AGE_RANGE_INVALID`.

**`PATCH /admin/categories/:id`** — thay `updateCategory`: `name`, `code`, `discipline_id`, `weight_class` (`null` = không
chia cân), `gender` (`null` = hỗn hợp), `age_min`, `age_max`, `type`, `bracket_type`, `max_participants` (đều tùy chọn).
**Không còn `isLocked`** trong body: dùng hai route khóa bên dưới. Lỗi: `409 CATEGORY_NAME_EXISTS`,
`409 CATEGORY_LOCKED` (đổi `discipline_id` khi đã khóa), `400 AGE_RANGE_INVALID`, `400 DISCIPLINE_INACTIVE`, và hai lỗi
chặn sửa luật của hạng mục:

- `409 CATEGORY_HAS_BRACKET`: đổi `type`, `bracket_type` hoặc `discipline_id` khi hạng mục đã có sơ đồ (nháp hoặc đã công bố).
- `409 CATEGORY_IN_USE`: đổi `type`, `discipline_id`, `gender`, `age_min` hoặc `age_max` khi còn hồ sơ đăng ký chưa xóa.

Chỉ tính là "đổi" khi giá trị gửi lên khác giá trị đang lưu (gửi lại đúng giá trị cũ không bị chặn). `name`, `code`,
`weight_class`, `max_participants` luôn sửa được. BE kiểm theo thứ tự: `EMPTY_UPDATE`, `CATEGORY_NOT_FOUND`,
`CATEGORY_HAS_BRACKET`, `CATEGORY_LOCKED`, loại hình (`DISCIPLINE_NOT_FOUND`, `DISCIPLINE_INACTIVE`), `CATEGORY_IN_USE`,
tuổi, tên trùng.

**`POST /admin/categories/:id/lock`** và **`/unlock`** (200, trả hạng mục) — thay `setCategoryLocked`. Gọi lại với cùng
trạng thái không đổi gì. Khóa = ngừng nhận đăng ký (đăng ký mới, duyệt, từ chối ở hạng mục đã khóa đều `409 CATEGORY_LOCKED`;
loại hồ sơ vẫn làm được) và là điều kiện để bốc thăm (chưa khóa thì `409 CATEGORY_NOT_LOCKED`). **Mở khóa khi hạng mục đã
có sơ đồ** (nháp hoặc đã công bố) → `409 CATEGORY_HAS_BRACKET`, vì sơ đồ dựng từ danh sách đã khóa.

**`DELETE /admin/categories/:id`** → 204 (xóa mềm). `404 CATEGORY_NOT_FOUND`; `409 CATEGORY_IN_USE` khi còn hồ sơ đăng ký
chưa xóa.

### 4.6 Đăng ký (`/admin/events/:eventId/registrations`, `/admin/registrations/:id`)

Hồ sơ đăng ký = một VĐV (hoặc một đội) trong một hạng mục của giải, **do BTC nhập thay CLB**. Trạng thái: `PENDING` (chờ
duyệt) → `CONFIRMED` (đã duyệt) hoặc `DISQUALIFIED` (bị từ chối hoặc bị loại). Cá nhân là một hồ sơ; đội là hồ sơ trưởng
đội kèm hồ sơ của từng thành viên. Duyệt, từ chối, loại, gỡ, hủy gọi theo **id hồ sơ trưởng đội** và áp cho cả đội; sửa bản
chụp (`PATCH .../snapshot`) chỉ đổi hồ sơ trưởng đội. Gọi theo id thành viên → `400 REGISTRATION_IS_TEAM_MEMBER`.

Ví dụ GET dưới đây lấy từ giải 11 (CCCD và ảnh để trống cho gọn). Ví dụ của route ghi dựng theo code.

| Route                                                              | Quyền                           | Trả                                                                                    |
| ------------------------------------------------------------------ | ------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /admin/events/:eventId/registrations`                         | `REGISTRATIONS_LIST`            | Mảng hồ sơ chưa xóa của giải, mới nhất trước, mỗi dòng là cá nhân hoặc trưởng đội      |
| `GET /admin/events/:eventId/clubs/:clubId/registrations`           | `REGISTRATIONS_CLUB_LIST`       | Như trên nhưng chỉ VĐV của CLB, thêm hồ sơ BTC đã **gỡ** (`removed`, `removed_reason`) |
| `GET /admin/events/:eventId/clubs/:clubId/athlete-entries`         | `REGISTRATIONS_CLUB_ATHLETES`   | Mảng từng dòng hồ sơ của VĐV thuộc CLB (cả thành viên đội, cả hồ sơ đã gỡ)             |
| `POST /admin/events/:eventId/registrations/individual` (201)       | `REGISTRATIONS_CREATE`          | Hồ sơ `PENDING` vừa tạo                                                                |
| `POST /admin/events/:eventId/registrations/team` (201)             | `REGISTRATIONS_CREATE_TEAM`     | Hồ sơ trưởng đội (kèm `members`)                                                       |
| `POST /admin/events/:eventId/registrations/approve-all` (200)      | `REGISTRATIONS_APPROVE_ALL`     | `{ "approved": <số đã duyệt>, "total": <số hồ sơ chờ duyệt> }`                         |
| `POST /admin/registrations/:id/approve` (204)                      | `REGISTRATIONS_APPROVE`         | Không body                                                                             |
| `POST /admin/registrations/:id/reject` (204)                       | `REGISTRATIONS_REJECT`          | Không body                                                                             |
| `POST /admin/registrations/:id/disqualify` (204)                   | `REGISTRATIONS_DISQUALIFY`      | Không body                                                                             |
| `DELETE /admin/registrations/:id` (204), body `{ "reason"?: ... }` | `REGISTRATIONS_DELETE`          | Không body (gỡ hồ sơ khỏi giải)                                                        |
| `DELETE /admin/registrations/:id/cancel` (204)                     | `REGISTRATIONS_CANCEL`          | Không body (hủy hồ sơ nhập nhầm)                                                       |
| `PATCH /admin/registrations/:id/snapshot` (204)                    | `REGISTRATIONS_UPDATE_SNAPSHOT` | Không body (sửa bản chụp hồ sơ VĐV của giải)                                           |

Mọi route trong mục này: `404 EVENT_NOT_FOUND` (route có `:eventId`) hoặc `404 REGISTRATION_NOT_FOUND` (route có `:id`).

**Response một hồ sơ** (danh sách, tạo cá nhân, tạo đội):

```json
{
  "id": 208,
  "event_id": 11,
  "event_start": "2026-12-28T01:00:00.000Z",
  "status": "CONFIRMED",
  "registered_at": "2026-12-09T04:54:12.580Z",
  "athlete": {
    "full_name": "Thử Nghiệm Đợt 1 1796792048991 VĐV B4",
    "gender": "M",
    "dob": "2000-01-01",
    "cccd": "",
    "cccd_front_url": null,
    "cccd_back_url": null,
    "avatar_url": null
  },
  "members": [],
  "is_team": false,
  "club": {
    "id": 25,
    "name": "Thử Nghiệm Đợt 1 1796792048991 CLB 1",
    "short_name": "SMA8991",
    "color": "#3A3A40"
  },
  "category": {
    "id": 45,
    "name": "Thử Nghiệm Đợt 1 1796792048991 RR Mở -80kg",
    "weight_class": "80",
    "age_min": null,
    "age_max": null,
    "age_group": "Mọi lứa",
    "discipline_id": 11,
    "discipline_name": "Thử Nghiệm Đợt 1 1796792048991 Loại hình",
    "is_team": false,
    "is_locked": true
  },
  "other_entries": []
}
```

- `athlete`, mỗi phần tử của `members`: **bản chụp** hồ sơ VĐV của riêng giải này (7 trường như trên) nếu hồ sơ đã được
  duyệt, chưa duyệt thì là hồ sơ gốc của VĐV. `members` chỉ có ở hồ sơ trưởng đội (`is_team = true`), cá nhân là `[]`.
- `other_entries`: các hồ sơ khác (chưa xóa) của cùng VĐV trong cùng giải, `{ category_name, status }`.
- `GET .../clubs/:clubId/registrations` thêm `removed` (boolean, `true` = BTC đã gỡ) và `removed_reason` (`""` hoặc `null`
  khi không có lý do). Hồ sơ đã **hủy** (`cancel`) không hiện ở đây. Response **không có `removed_by`**.

`GET .../clubs/:clubId/athlete-entries` (để biết VĐV đã ở hạng mục nào, trước khi cho chọn):

```json
[
  {
    "registration_id": 199,
    "athlete_id": 142,
    "category_id": 44,
    "category_name": "Thử Nghiệm Đợt 1 1796792048991 KO Nam -70kg",
    "status": "CONFIRMED",
    "removed": false,
    "is_lead": null,
    "is_team_category": false
  }
]
```

`is_lead`: `null` = hồ sơ cá nhân, `true` = trưởng đội, `false` = thành viên đội.

**`POST .../registrations/individual`** (201) — body `{ "category_id": 44, "athlete_id": 142 }` (hai số nguyên dương, bắt buộc).

**`POST .../registrations/team`** (201):

| Trường               | Kiểu    | Ghi chú                                                                                   |
| -------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `category_id`        | số      | Bắt buộc, hạng mục đồng đội (`type = TEAM`)                                               |
| `lead_athlete_id`    | số      | Bắt buộc, trưởng đội                                                                      |
| `member_athlete_ids` | mảng số | Bắt buộc, 1–20 người, không gồm trưởng đội, không trùng nhau, **cùng CLB** với trưởng đội |

Điều kiện đăng ký (BE kiểm theo thứ tự này): giải chưa `ENDED` (`409 EVENT_ENDED`); hạng mục có trong giải
(`404 CATEGORY_NOT_FOUND`) và đúng loại cá nhân/đồng đội (`400 CATEGORY_TYPE_MISMATCH`); hạng mục chưa khóa
(`409 CATEGORY_LOCKED`); VĐV có thật (`404 ATHLETE_NOT_FOUND`), đang hoạt động (`400 ATHLETE_INACTIVE`); giới tính khớp
hạng mục có `gender` (`400 GENDER_MISMATCH`); hạng mục giới hạn tuổi thì VĐV phải có ngày sinh (`400 ATHLETE_DOB_REQUIRED`)
và tuổi = **năm bắt đầu giải (giờ Việt Nam) − năm sinh** nằm trong `age_min`–`age_max` (`400 AGE_OUT_OF_RANGE`); chưa có
hồ sơ nào của VĐV ở hạng mục này (`409 ALREADY_REGISTERED`). Với đội thêm `400 TEAM_MEMBERS_INVALID` (thành viên trùng nhau
hoặc trùng trưởng đội) và `400 TEAM_CLUB_MISMATCH`. BE không kiểm `registration_open_at`, `registration_close_at` khi BTC nhập.

**Đổi trạng thái** (cả đội nếu là trưởng đội):

| Route                | Từ trạng thái             | Sang           | Điều kiện khác                                                                                                        |
| -------------------- | ------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `approve`            | `PENDING`, `DISQUALIFIED` | `CONFIRMED`    | Giải chưa `ENDED`, hạng mục chưa khóa. Lần duyệt đầu chụp hồ sơ VĐV vào bản chụp của giải                             |
| `reject`             | `PENDING`                 | `DISQUALIFIED` | Hạng mục chưa khóa                                                                                                    |
| `disqualify`         | `PENDING`, `CONFIRMED`    | `DISQUALIFIED` | Làm được cả khi hạng mục đã khóa. Không sửa sơ đồ: nếu VĐV đã trong sơ đồ, BTC ghi thắng cho đối thủ ở trận (mục 4.8) |
| `approve-all` (giải) | `PENDING`                 | `CONFIRMED`    | Chỉ hạng mục chưa khóa; `total` đếm cả hồ sơ `PENDING` ở hạng mục đã khóa nên `approved < total` là còn sót           |

Sai trạng thái → `409 REGISTRATION_STATUS_INVALID`. Hồ sơ đã bị `DISQUALIFIED` vẫn giữ trong danh sách và duyệt lại được.

**Gỡ và hủy** (cả đội nếu là trưởng đội, đều xóa mềm):

- `DELETE /admin/registrations/:id` (**gỡ**): làm ở mọi trạng thái, body tùy chọn `{ "reason": "Sai hạng cân" }` (≤ 255 ký tự).
  CLB vẫn thấy hồ sơ trong danh sách của CLB (`removed: true`). Hồ sơ đang là góc của một trận → `409 REGISTRATION_IN_BRACKET`:
  bốc lại vẫn lấy mọi hồ sơ `CONFIRMED`, nên phải **loại** hồ sơ (`disqualify`) rồi bốc lại sơ đồ (mục 4.7) trước khi gỡ.
- `DELETE /admin/registrations/:id/cancel` (**hủy**): chỉ hồ sơ `PENDING` BTC nhập nhầm; không hiện lại ở bất cứ đâu. Hồ sơ đã
  duyệt hoặc đã loại → `409 REGISTRATION_STATUS_INVALID`.

**`PATCH /admin/registrations/:id/snapshot`** (204) — sửa bản chụp hồ sơ VĐV **của giải này** (hồ sơ gốc ở `/admin/athletes`
không đổi). Chỉ hồ sơ `CONFIRMED` (khác → `409 REGISTRATION_STATUS_INVALID`). Cần thêm quyền `ATHLETES_UPDATE`.

| Trường                                          | Kiểu                       | Ghi chú                         |
| ----------------------------------------------- | -------------------------- | ------------------------------- |
| `full_name`                                     | string 1–255               | **Bắt buộc**                    |
| `gender`                                        | `"M"` hoặc `"F"`           | Tùy chọn                        |
| `dob`                                           | `"YYYY-MM-DD"` hoặc `null` | Tùy chọn; `null` xóa ngày sinh  |
| `cccd`                                          | string ≤ 20                | Tùy chọn; `""` xóa số           |
| `cccd_front_url`, `cccd_back_url`, `avatar_url` | string ≤ 500 hoặc `null`   | Tùy chọn; chỉ lưu đường dẫn ảnh |

Trường không gửi giữ giá trị đang có trong bản chụp. Sau khi sửa BE kiểm lại giới tính và tuổi với hạng mục:
`400 GENDER_MISMATCH`, `400 ATHLETE_DOB_REQUIRED`, `400 AGE_OUT_OF_RANGE`.

### 4.7 Sơ đồ thi đấu (`/admin/categories/:id/bracket`)

Mỗi hạng mục có tối đa một sơ đồ, trạng thái nằm ở `bracket` của hạng mục: `none` → `draft` (vừa bốc, BTC xem và sửa, chưa
có kết quả) → `published` (đã công bố: trận được xếp sàn và ghi kết quả). Điều kiện bốc thăm: hạng mục đã **khóa danh
sách** (mục 4.5), chỉ hồ sơ `CONFIRMED` (cá nhân và trưởng đội) tham gia, từ **2 đến 256** người. Kiểu sơ đồ là loại trực
tiếp (`SINGLE_ELIMINATION`, trong response là `KO`) hoặc vòng tròn (`ROUND_ROBIN`, `RR`). Mọi route ghi trả **sơ đồ sau
khi ghi** (cùng dạng `GET`).

| Route                                              | Quyền                   | Ghi chú                                                       |
| -------------------------------------------------- | ----------------------- | ------------------------------------------------------------- |
| `GET /admin/categories/:id/bracket`                | `BRACKETS_DETAIL`       | Sơ đồ; **chưa bốc thì 200 với thân rỗng** (không phải `null`) |
| `GET /admin/categories/:id/bracket/setup`          | `BRACKETS_SETUP`        | Người đủ điều kiện bốc và các luật bị vi phạm (chỉ cảnh báo)  |
| `POST /admin/categories/:id/bracket` (200)         | `BRACKETS_CREATE`       | Bốc thăm sơ đồ nháp                                           |
| `POST /admin/categories/:id/bracket/redraw` (200)  | `BRACKETS_REDRAW`       | Bốc lại, quay về nháp                                         |
| `POST /admin/categories/:id/bracket/publish` (200) | `BRACKETS_PUBLISH`      | Công bố sơ đồ nháp                                            |
| `PUT /admin/categories/:id/bracket/slots`          | `BRACKETS_UPDATE_SLOTS` | Xếp tay sơ đồ loại trực tiếp nháp                             |
| `PUT /admin/categories/:id/bracket/corners`        | `BRACKETS_SWAP_CORNERS` | Đổi góc đỏ ↔ xanh các trận vòng tròn chưa đấu                 |

Mọi route: `404 CATEGORY_NOT_FOUND`.

**`GET /admin/categories/:id/bracket`** (giải 11, hạng mục 44, rút gọn: mỗi mảng chỉ 1 phần tử; trận xem mục 4.8):

```json
{
  "category_id": 44,
  "type": "KO",
  "state": "published",
  "rounds": [
    { "label": "Tứ kết", "matches": ["(trận, dạng mục 4.8)"] },
    { "label": "Bán kết", "matches": ["(trận, dạng mục 4.8)"] },
    { "label": "Chung kết", "matches": ["(trận, dạng mục 4.8)"] }
  ],
  "participants": [
    {
      "registration_id": 199,
      "name": "Thử Nghiệm Đợt 1 1796792048991 VĐV A1",
      "year": "2000",
      "club": "Thử Nghiệm Đợt 1 1796792048991 CLB 1",
      "club_short": "SMA8991",
      "club_id": 25,
      "color": "#3A3A40"
    }
  ],
  "champion": null,
  "final_fighting": false,
  "same_club_pairs": []
}
```

- `state`: `draft` hoặc `published` (chưa có sơ đồ thì không có thân, không có `none`).
- `rounds`: mỗi vòng có `label` ("Vòng 1/8", "Tứ kết", "Bán kết", "Chung kết" cho KO, các vòng sớm hơn "Vòng r"; "Vòng r" cho
  RR) và `matches` theo vị trí. **KO có cả trận BYE** (`status = "BYE"`); RR chỉ có trận thật.
- `participants`: người được bốc (tên và năm sinh theo bản chụp của giải); `registration_id` là id hồ sơ đăng ký.
- `champion` (`{ name, club }`): chỉ KO và chỉ khi trận chung kết đã xong; còn lại `null`. `final_fighting`: chung kết đang đấu.
- `same_club_pairs`: chỉ KO, các cặp vòng 1 cùng CLB, dạng `"<tên viết tắt CLB, không có thì tên CLB>: <tên đỏ> – <tên xanh>"`, để soát bản nháp.
- Route sơ đồ không trả bảng huy chương, bảng điểm vòng tròn: FE đặt `standings`, `table` là `null`; huy chương của hạng
  mục lấy ở `GET /admin/categories/:id/medals`.

**`GET /admin/categories/:id/bracket/setup`** (hạng mục 39 của giải 10, chỉ có 1 VĐV):

```json
{
  "participants": [
    {
      "registration_id": 23,
      "name": "Phan Đức Nam",
      "year": "2002",
      "club": "Đoàn An Giang",
      "club_short": "AGI",
      "club_id": 15,
      "color": "#3A3A40"
    }
  ],
  "club_count": 1,
  "violations": ["Số đơn vị tối thiểu: 3 — hiện có 1 đơn vị."]
}
```

`violations` là câu tiếng Việt, **chỉ cảnh báo, không chặn bốc thăm**: dưới 3 CLB, hoặc CLB có hơn 3 VĐV trong hạng mục.

**`POST /admin/categories/:id/bracket`** — bốc thăm:

| Trường            | Kiểu                                  | Ghi chú                                                                          |
| ----------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `type`            | `SINGLE_ELIMINATION` \| `ROUND_ROBIN` | Bắt buộc; BE ghi luôn vào `bracket_type` của hạng mục                            |
| `avoid_same_club` | boolean                               | Bắt buộc; `true` = VĐV cùng CLB gặp nhau muộn nhất có thể (chỉ có tác dụng ở KO) |

Bốc lại đè lên sơ đồ nháp cũ. Lỗi: `409 EVENT_ENDED`; `409 CATEGORY_NOT_LOCKED` (chưa khóa danh sách);
`409 BRACKET_PUBLISHED` (đã công bố: dùng `redraw`); `400 NOT_ENOUGH_ENTRIES` (dưới 2 hồ sơ đã duyệt);
`400 TOO_MANY_ENTRIES` (quá 256); `409 BRACKET_SCHEDULED` (có trận của hạng mục đang nằm trong lịch nháp).
Với KO, các ô BYE được chia đều hai nửa sơ đồ (mỗi cặp vòng 1 tối đa một BYE).

**`POST /admin/categories/:id/bracket/redraw`** — không body. Bốc lại cùng kiểu sơ đồ, **luôn tách CLB**, sơ đồ đã công bố
quay về `draft`. Lỗi: `404 BRACKET_NOT_FOUND` (chưa có sơ đồ); `409 EVENT_ENDED`; `409 BRACKET_HAS_RESULTS` (đã có trận
đang đấu hoặc đã xong); `409 BRACKET_SCHEDULED` (có trận nằm trong lịch nháp hoặc lịch đã công bố: gỡ khỏi lịch trước, mục
4.9); `400 NOT_ENOUGH_ENTRIES`, `400 TOO_MANY_ENTRIES`.

**`POST /admin/categories/:id/bracket/publish`** — không body. `draft` → `published`: từ lúc này trận được xếp sàn (mục 4.9)
và ghi kết quả (mục 4.8). Sơ đồ không ở trạng thái nháp → `409 BRACKET_NOT_DRAFT`.

**`PUT /admin/categories/:id/bracket/slots`** — xếp tay KO nháp. Body (mảng 2–256 phần tử):

```json
{ "slots": [12, 15, 18, null] }
```

`slots` là các ô vòng 1 theo thứ tự, **cặp thứ i là ô 2i và 2i+1**; mỗi ô là id hồ sơ đã duyệt (`registration_id` trong
`participants`) hoặc `null` (BYE). Độ dài phải đúng cỡ nhánh (lũy thừa của 2 vừa đủ số người), mỗi người đúng một ô, không
cặp nào cả hai ô BYE; sai → `400 INVALID_SLOTS`. Lỗi khác: `400 NOT_KNOCKOUT` (hạng mục không phải KO);
`409 BRACKET_NOT_DRAFT`; `409 EVENT_ENDED`; `409 BRACKET_HAS_RESULTS`; `409 BRACKET_SCHEDULED`; `400 NOT_ENOUGH_ENTRIES`;
`400 TOO_MANY_ENTRIES`.

**`PUT /admin/categories/:id/bracket/corners`** — body `{ "match_ids": [101, 102] }` (mảng số, ít nhất 1 phần tử): đổi góc
đỏ ↔ xanh của các trận vòng tròn đó. Lỗi: `400 NOT_ROUND_ROBIN` (hạng mục không phải vòng tròn);
`400 MATCH_NOT_SWAPPABLE` (có trận không thuộc hạng mục, hoặc không còn ở trạng thái `SCHEDULED`).

### 4.8 Trận và kết quả (`/admin/events/:eventId/matches`, `/admin/matches/:id`)

Trận sinh ra khi bốc thăm, thuộc sơ đồ của một hạng mục.

| Route                                 | Quyền                   | Trả                                                                                                                         |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/events/:eventId/matches`  | `MATCHES_LIST`          | Mảng trận của giải, **bỏ trận BYE**, sắp theo thứ tự hạng mục (như mục 4.5), vòng, vị trí trong vòng. `404 EVENT_NOT_FOUND` |
| `GET /admin/matches/:id`              | `MATCHES_DETAIL`        | Một trận (kể cả BYE). `404 MATCH_NOT_FOUND`                                                                                 |
| `PUT /admin/matches/:id/result` (200) | `MATCHES_RECORD_RESULT` | `{ "notices": [...] }`                                                                                                      |

`GET .../matches?published=1` chỉ lấy trận của hạng mục **đã công bố sơ đồ** (những trận BTC vận hành); không gửi thì lấy
mọi hạng mục đã bốc, cả nháp. Giá trị khác `1` → 400.

**Một trận** (giải 11, bán kết; đủ mọi trường):

```json
{
  "id": 49,
  "event_id": 11,
  "category_id": 44,
  "category_name": "Thử Nghiệm Đợt 1 1796792048991 KO Nam -70kg",
  "category_gender": "M",
  "category_age_group": "O18",
  "category_published": true,
  "category_bracket": "published",
  "bracket_rounds": 3,
  "round_number": 2,
  "round_label": "Bán kết",
  "status": "SCHEDULED",
  "bye": false,
  "round_robin": false,
  "bout": 6,
  "day": 1,
  "date": "2026-12-28",
  "slot_id": 8,
  "slot_name": "Sàn 2",
  "queue_position": 2,
  "time": "08:20",
  "red": {
    "club_short": "",
    "club_id": null,
    "year": "",
    "known": false,
    "state": "tbd",
    "name": "Thắng trận #2",
    "club": "Chờ kết quả"
  },
  "blue": {
    "name": "Thử Nghiệm Đợt 1 1796792048991 VĐV A1",
    "club": "Thử Nghiệm Đợt 1 1796792048991 CLB 1",
    "club_short": "SMA8991",
    "club_id": 25,
    "year": "2000",
    "known": true,
    "state": ""
  },
  "red_registration_id": null,
  "blue_registration_id": 199,
  "red_athlete_id": null,
  "blue_athlete_id": 142,
  "score_red": 0,
  "score_blue": 0,
  "win_corner": null,
  "result_type": null,
  "result_text": "—",
  "win_text": "",
  "finish_round": null,
  "finish_time": null,
  "description": null
}
```

| Trường                                                                            | Ghi chú                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `category_gender`, `category_age_group`, `category_published`, `category_bracket` | Của hạng mục: `M`/`F`/`null`, nhãn tuổi, `true` khi sơ đồ đã công bố, `none`/`draft`/`published`                                                                                                                                                                                                      |
| `bracket_rounds`, `round_number`, `round_label`                                   | Số vòng của sơ đồ; vòng của trận (từ 1); nhãn vòng ("Chung kết", "Bán kết", "Tứ kết", "Vòng 1/8", còn lại "Vòng r")                                                                                                                                                                                   |
| `status`                                                                          | `SCHEDULED` (chờ đấu), `FIGHTING` (đang đấu), `FINISHED` (đã xong), `BYE` (miễn đấu, chỉ KO). `bye` = `status === "BYE"`                                                                                                                                                                              |
| `round_robin`                                                                     | `true` nếu trận thuộc sơ đồ vòng tròn                                                                                                                                                                                                                                                                 |
| `bout`                                                                            | Số trận do BE đánh khi công bố lịch; `null` khi trận chưa nằm trong lịch đã công bố                                                                                                                                                                                                                   |
| `day`, `date`, `slot_id`, `slot_name`, `queue_position`, `time`                   | Lấy từ lịch **đã công bố** (không phải nháp): ngày thứ mấy, ngày `YYYY-MM-DD`, sàn, vị trí trong hàng chờ sàn (từ 0), giờ dự kiến `HH:MM`. Chưa xếp sàn thì cả nhóm `null`                                                                                                                            |
| `red`, `blue`                                                                     | Một góc, xem bên dưới                                                                                                                                                                                                                                                                                 |
| `red_registration_id`, `blue_registration_id`                                     | Id hồ sơ đăng ký của hai góc (`null` khi góc chưa có người)                                                                                                                                                                                                                                           |
| `red_athlete_id`, `blue_athlete_id`                                               | Id VĐV (hồ sơ gốc) của hai góc (một VĐV có thể ở nhiều hạng mục)                                                                                                                                                                                                                                      |
| `score_red`, `score_blue`                                                         | Luôn `0` (chưa có chấm điểm)                                                                                                                                                                                                                                                                          |
| `win_corner`, `result_type`, `finish_round`, `finish_time`, `description`         | Kết quả chính thức BTC ghi (mục dưới); `null` khi chưa có. Trận BYE có `win_corner = "RED"` sẵn                                                                                                                                                                                                       |
| `result_text`, `win_text`                                                         | Chữ sẵn để hiện. `result_text`: `"KO"`, `"TKO"`, `"Khuất phục (Submission)"`, `"Thắng điểm (Decision)"`, `"Bỏ cuộc / xử thắng (W.O)"`, `"Chưa xác định phương thức"` (đã xong, chưa ghi cách thắng), `"Đang diễn ra"`, `"—"` (chưa đấu). `win_text`: `"Đỏ thắng"`, `"Xanh thắng"`, `""` khi chưa xong |

**Một góc (`red`, `blue`)**: `name`, `club`, `club_short`, `club_id`, `year` (năm sinh, `"—"` khi chưa có ngày sinh), `known`,
`state`. Góc có người: `known = true`, `state` = `"win"` / `"lose"` (trận đã xong) hoặc `""`. Góc chưa có người là **chữ giữ
chỗ** với `known = false`, `state = "tbd"`, `club_id = null`:

| `name`                    | `club`                  | Khi nào                                   |
| ------------------------- | ----------------------- | ----------------------------------------- |
| `Thắng trận #n`           | `Chờ kết quả`           | Chờ người thắng trận nguồn số `n` (KO)    |
| `Thắng trận (chưa có số)` | `Chờ kết quả`           | Trận nguồn chưa có số (chưa công bố lịch) |
| `Đặc cách`                | `Chờ kết quả`           | Trận nguồn là trận BYE                    |
| `Miễn đấu (BYE)`          | `Đặc cách vào vòng sau` | Góc xanh của trận BYE                     |
| `Chưa xác định`           | `""`                    | Không có người cũng không có trận nguồn   |

**`PUT /admin/matches/:id/result`** — ghi hoặc **sửa** kết quả chính thức; người thắng được đưa vào góc của trận kế (KO).
Trận chuyển sang `FINISHED`. Giải đã `ENDED` vẫn ghi được (BTC sửa sau giải). **Không có hòa, không có "không kết quả"**:
luôn phải chọn góc thắng.

| Trường         | Kiểu                                                          | Ghi chú                                     |
| -------------- | ------------------------------------------------------------- | ------------------------------------------- |
| `win_corner`   | `"RED"` hoặc `"BLUE"`                                         | **Bắt buộc**                                |
| `result_type`  | `KO`, `TKO`, `SUBMISSION`, `DECISION`, `WALKOVER` hoặc `null` | Cách thắng; `null` = chưa ghi               |
| `finish_round` | số nguyên 1–20 hoặc `null`                                    | Hiệp kết thúc (tính cả hiệp phụ)            |
| `finish_time`  | `"M:SS"` hoặc `"MM:SS"` hoặc `null`                           | Thời điểm kết thúc trong hiệp, vd. `"1:45"` |
| `description`  | string ≤ 1000 hoặc `null`                                     | Mô tả cách thắng                            |

Trường không gửi coi như `null`: gửi lại kết quả để sửa thì phải gửi đủ các trường muốn giữ. Response (mẫu dựng theo code;
`tone` là `info`, `warn` hoặc `err`):

```json
{
  "notices": [
    {
      "text": "Nhánh đấu đã cập nhật: Thử Nghiệm VĐV A1 vào bán kết (trận #5).",
      "tone": "info"
    },
    {
      "text": "Màn chấm điểm của trọng tài đang mở không tự cập nhật — báo trọng tài tải lại. Màn khán giả tự làm mới theo chu kỳ.",
      "tone": "warn"
    }
  ]
}
```

Dòng `info` đầu có khi trận có trận kế; với trận chung kết KO là `"Đây là trận chung kết: kết quả chung cuộc đã được ghi."`;
vòng tròn không có dòng này. Dòng `warn` luôn có. Lỗi: `404 MATCH_NOT_FOUND`; `409 MATCH_IS_BYE` (trận miễn đấu);
`409 MATCH_NOT_READY` (còn thiếu một góc, đang chờ người thắng trận nguồn); `409 BRACKET_NOT_PUBLISHED`;
`409 NEXT_MATCH_STARTED` (sửa kết quả sẽ đổi người ở trận kế đã đang đấu hoặc đã xong).

### 4.8a Kết quả giải (`/admin/events/:eventId/results`)

| Route                                | Quyền                   | Trả                                                                                                                                                                                                                    |
| ------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/events/:eventId/results` | `RESULTS_LIST`          | Bục trao giải, bảng tổng sắp theo CLB, hạng mục đội chưa hỗ trợ, hạng mục có WO. `404 EVENT_NOT_FOUND`                                                                                                                 |
| `GET /admin/categories/:id/medals`   | `RESULTS_MEDALS_DETAIL` | Điều chỉnh huy chương đã lưu của hạng mục: `[{ registration_id, eligible, btc_points, decision }]`. `404 CATEGORY_NOT_FOUND`                                                                                           |
| `PUT /admin/categories/:id/medals`   | `RESULTS_MEDALS_UPDATE` | Body `{ rows: [...] }` cùng khuôn, **ghi đè** toàn bộ. `400 REGISTRATION_NOT_IN_CATEGORY`, `DUPLICATE_REGISTRATION`, `BTC_POINTS_INCOMPLETE` (vòng tròn có điểm BTC mà thiếu người được xét); `404 CATEGORY_NOT_FOUND` |

Chỉ đọc, không có bảng riêng: huy chương tính từ trận mỗi lần gọi (cùng luật với hồ sơ VĐV công khai). Loại trực tiếp: vàng
thắng chung kết, bạc thua chung kết, đồng cho hai người thua bán kết. Vòng tròn: chỉ trao khi mọi trận đã xong, xếp theo số
trận thắng rồi số trận thua. Hạng mục **chưa có vàng và bạc** không xuất hiện trong `podiums`. Hạng mục đồng đội (`TEAM`)
không tính huy chương, nằm ở `unsupported`.

Điều chỉnh của BTC (bảng `medal_adjustments`, chỉ lưu dòng khác mặc định) áp sau khi tính theo trận: vòng tròn có
`btc_points` thì xếp lại người có điểm theo điểm giảm dần (bằng điểm giữ thứ tự thi đấu); `eligible: false` hoặc
`decision: "NONE"` thì **ô của người đó để trống** (`gold`/`silver` là `null`, đồng bớt một người), người khác không được
đôn lên và tổng sắp không tính huy chương đó. `WAIVED` (miễn trừ quy định bỏ cuộc) chỉ ghi nhận, không đổi kết quả. Mỗi
người nhận có thêm `registration_id`. Hồ sơ VĐV công khai vẫn đếm huy chương theo trận, chưa áp điều chỉnh.

```json
{
  "category_count": 24,
  "podiums": [
    {
      "category_id": 7,
      "name": "Hiện đại Nam 56kg - O18",
      "discipline_id": 1,
      "discipline_name": "Hiện đại",
      "gender": "M",
      "age_group": "O18",
      "round_robin": false,
      "gold": {
        "name": "Nguyễn Phú Thịnh",
        "unit": "Công An Nhân Dân",
        "unit_id": 3,
        "year": "2003"
      },
      "silver": {
        "name": "Nguyễn Kế Nhon",
        "unit": "TP. Hồ Chí Minh",
        "unit_id": 5,
        "year": "1998"
      },
      "bronze": [
        {
          "name": "Võ Tiến Đạt",
          "unit": "Thái Nguyên",
          "unit_id": 9,
          "year": "2001"
        }
      ]
    }
  ],
  "tally": [
    {
      "unit_id": 3,
      "name": "Công An Nhân Dân",
      "short_name": "CA",
      "color": "#e11d48",
      "gold": 1,
      "silver": 0,
      "bronze": 0,
      "total": 1
    }
  ],
  "unsupported": [
    {
      "name": "Duo Nam",
      "why": "Nội dung đội (Duo): API chưa hỗ trợ tính huy chương cho dạng đội."
    }
  ],
  "walkovers": [
    { "category_id": 7, "category": "Hiện đại Nam 56kg - O18", "count": 1 }
  ]
}
```

`tally` chỉ có CLB có huy chương, sắp theo vàng, bạc, đồng giảm dần. `year` là năm sinh, rỗng khi VĐV chưa có ngày sinh.
`walkovers` đếm trận đã xong có `result_type = WALKOVER`, để BTC rà lại huy chương.

### 4.9 Lịch theo sàn (`/admin/events/:eventId/schedule`, `/admin/events/:eventId/days`)

**Sàn** (mat) là một sàn trong **một ngày** thi đấu, có hàng chờ các trận. Lịch có hai lớp:

- **Bảng nháp**: `PUT schedule` lưu sàn vào DB và hàng chờ nháp (`queue`). Thông tin sàn (tên, giờ bắt đầu, phút mỗi trận,
  nghỉ, trễ, ngày lịch) **áp ngay**, nên `slot_name`, `time`, `date` của trận đã công bố trên sàn đó đổi theo; `slot_id`,
  `queue_position`, `bout` của trận chỉ đổi khi chốt. Đổi số ngày (`day`) của sàn đã có trận công bố → `409 SLOT_IN_USE`.
- **Đã công bố**: `POST schedule/publish` chép hàng chờ nháp sang lịch chính thức và đánh lại số trận (`bout`).

Chỉ trận của hạng mục **đã công bố sơ đồ** và không phải BYE xếp được vào sàn.

| Route                                                | Quyền               | Trả                                     |
| ---------------------------------------------------- | ------------------- | --------------------------------------- |
| `GET /admin/events/:eventId/schedule`                | `SCHEDULES_DETAIL`  | Bảng xếp sàn (nháp)                     |
| `PUT /admin/events/:eventId/schedule`                | `SCHEDULES_UPDATE`  | Bảng đã lưu kèm `warnings`              |
| `POST /admin/events/:eventId/schedule/publish` (200) | `SCHEDULES_PUBLISH` | `{ ok, written, renumbered, warnings }` |
| `GET /admin/events/:eventId/days`                    | `SCHEDULES_DAYS`    | Mảng `[{ day, date }]`                  |

Mọi route: `404 EVENT_NOT_FOUND`; route ghi thêm `409 EVENT_ENDED` khi giải đã kết thúc.

**`GET /admin/events/:eventId/schedule`** (giải 11, rút gọn còn 1 sàn):

```json
{
  "days": [{ "day": 1, "date": "2026-12-28" }],
  "slots": [
    {
      "id": 7,
      "name": "Sàn 1",
      "day": 1,
      "start_time": "08:00",
      "match_minutes": 8,
      "rest_minutes": 2,
      "delay_minutes": 0,
      "max_matches": null,
      "display_order": 0,
      "queue": [51, 58, 48, 56, 47, 55]
    }
  ],
  "published_at": "2026-12-09T04:54:14.372Z"
}
```

`slots` sắp theo ngày, `display_order`, id. `queue` là id trận trong hàng chờ **nháp** theo thứ tự (vị trí trong mảng =
vị trí trong hàng chờ). `published_at` là lúc công bố gần nhất (`null` nếu chưa công bố). `days` suy ra từ các sàn: ngày
không có sàn nào thì không có. `GET .../days` trả riêng mảng `days` (`[{ "day": 1, "date": "2026-12-28" }]`).

**`PUT /admin/events/:eventId/schedule`** — **thay cả bảng nháp**: sàn đang có trong DB mà không có trong body bị xóa, hàng
chờ nháp của cả giải được ghi lại đúng theo `queue`. Body:

```json
{
  "days": [{ "day": 1, "date": "2026-12-28" }],
  "slots": [
    {
      "id": 7,
      "name": "Sàn 1",
      "day": 1,
      "start_time": "08:00",
      "match_minutes": 8,
      "rest_minutes": 2,
      "delay_minutes": 0,
      "max_matches": null,
      "display_order": 0,
      "queue": [51, 58, 48]
    },
    {
      "id": null,
      "name": "Sàn 3",
      "day": 1,
      "start_time": "08:00",
      "match_minutes": 8,
      "rest_minutes": 2,
      "delay_minutes": 0,
      "max_matches": 30,
      "display_order": 2,
      "queue": []
    }
  ]
}
```

| Trường                  | Kiểu                     | Ghi chú                                                            |
| ----------------------- | ------------------------ | ------------------------------------------------------------------ |
| `days[].day`            | số 1–30                  | Ngày thứ mấy của giải; tối đa 30 ngày, không trùng                 |
| `days[].date`           | `"YYYY-MM-DD"`           | Ngày lịch có thật, không trùng ngày khác                           |
| `slots[].id`            | số, `null` hoặc bỏ trống | **`null` hoặc không gửi = sàn mới**; số = sàn đã có (lấy từ `GET`) |
| `slots[].name`          | string 1–50              |                                                                    |
| `slots[].day`           | số 1–30                  | Phải có trong `days`                                               |
| `slots[].start_time`    | `"HH:MM"`                | Giờ bắt đầu (00:00–23:59)                                          |
| `slots[].match_minutes` | số 1–120                 | Phút dự kiến mỗi trận                                              |
| `slots[].rest_minutes`  | số 0–120                 | Phút nghỉ giữa hai trận liên tiếp                                  |
| `slots[].delay_minutes` | số 0–600                 | Phút trễ cộng vào giờ bắt đầu                                      |
| `slots[].max_matches`   | số 1–500 hoặc `null`     | `null` = không giới hạn                                            |
| `slots[].display_order` | số 0–100                 | Thứ tự hiển thị trong ngày, nhỏ đứng trước                         |
| `slots[].queue`         | mảng id trận (≤ 500)     | Thứ tự trận trong hàng chờ nháp                                    |

Tối đa 300 sàn cho cả giải. Giờ dự kiến của trận ở vị trí `p` = `start_time` + `delay_minutes` + `p` × (`match_minutes` +
`rest_minutes`).

Response: cùng dạng `GET schedule` thêm `warnings` (mảng câu tiếng Việt, **chỉ cảnh báo, không chặn**), vd. (ví dụ):

```json
{
  "days": [{ "day": 1, "date": "2026-12-28" }],
  "slots": ["(như GET schedule)"],
  "published_at": "2026-12-09T04:54:14.372Z",
  "warnings": ["Thử Nghiệm KO Nam -70kg: còn 2 trận chưa xếp sàn"]
}
```

Các cảnh báo: trận kế bắt đầu trước khi trận nguồn kết thúc, trận nguồn xếp ngày sau hoặc chưa xếp sàn; cùng một VĐV có hai
trận chồng giờ ở hai sàn cùng ngày; sàn có hàng chờ dài hơn `max_matches` hoặc dự kiến kết thúc sau 24:00; hạng mục còn
trận chưa xếp sàn.

Lỗi: `400 DAYS_INVALID` (trùng số ngày, trùng ngày lịch, hoặc ngày lịch không có thật); `400 SLOT_DAY_INVALID` (sàn có `day`
không nằm trong `days`); `404 SLOT_NOT_FOUND` (`id` không thuộc giải hoặc gửi hai lần); `400 MATCH_DUPLICATED_IN_BOARD`
(một trận nằm trong hàng chờ nhiều lần); `400 MATCH_NOT_SCHEDULABLE` (trận không thuộc giải, là trận BYE, hoặc hạng mục
chưa công bố sơ đồ); `409 SLOT_IN_USE` (xóa sàn hoặc đổi `day` của sàn còn trận đã công bố: công bố lịch gỡ các trận đó
trước); `409 SLOT_STARTED`.

**Sàn đã bắt đầu** = sàn có trận đã công bố đang `FIGHTING` hoặc `FINISHED`. Sàn này **chỉ được đổi `name`**: phải còn trong
body và gửi nguyên giá trị cũ của `day` (kèm ngày lịch), `start_time`, `match_minutes`, `rest_minutes`, `delay_minutes`,
`max_matches`, `display_order`, và `queue` đúng bằng hàng chờ đã công bố; khác một điểm là `409 SLOT_STARTED`. FE vì vậy phải
gửi lại đúng `display_order` BE trả về.

**`POST /admin/events/:eventId/schedule/publish`** — lưu bảng (như `PUT`, cùng lỗi) rồi công bố, trong một lần ghi:

```json
{
  "board": {
    "days": [{ "day": 1, "date": "2026-12-28" }],
    "slots": ["(như body PUT)"]
  },
  "scope": "day",
  "day": 1
}
```

| Trường  | Kiểu               | Ghi chú                                                                                                                           |
| ------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `board` | object             | Bắt buộc, như body `PUT schedule`                                                                                                 |
| `scope` | `"day"` \| `"all"` | Bắt buộc: công bố một ngày hoặc cả giải                                                                                           |
| `day`   | số 1–30            | Bắt buộc gửi; dùng khi `scope = "day"` (phải có trong `board.days`, không thì `400 DAY_NOT_FOUND`), `scope = "all"` thì bị bỏ qua |

Công bố làm gì:

- `scope = "all"`: mọi trận có vị trí nháp khác vị trí đã công bố được chép sang (trận nháp trống bị gỡ khỏi lịch).
- `scope = "day"`: trận có sàn nháp ở ngày `day` được chép sang; trận đã công bố ở ngày `day` mà nháp trống thì bị gỡ; trận đã
  công bố ở ngày `day` nhưng nháp ở ngày khác thì **giữ nguyên** và có một dòng trong `warnings`.
- Sau khi chép mà hai trận cùng sàn cùng vị trí → `409 QUEUE_POSITION_CONFLICT`.
- **Đánh lại số trận (`bout`) cho cả giải**: theo ngày tăng dần; trong ngày lần lượt vị trí hàng chờ 0, 1, 2…, ở mỗi vị trí
  lần lượt các sàn theo `display_order` rồi id (xen kẽ giữa các sàn). Trận trên **sàn đã bắt đầu giữ số cũ**; trận khác
  nhận số nhỏ nhất (từ 1) chưa bị sàn đã bắt đầu giữ. Trận không có sàn thì `bout = null`.
- Ghi `schedule_published_at` của giải (mục 4.4).

Response (ví dụ):

```json
{ "ok": true, "written": 11, "renumbered": 11, "warnings": [] }
```

`written` = số trận có số `bout` sau khi đánh số, `renumbered` = số trận đổi số so với trước. `warnings` gồm các dòng giữ
nguyên ở trên rồi các cảnh báo của bảng nháp như ở `PUT`.

### 4.10 Thông báo của giải + thông báo đẩy (`/admin/events/:eventId/announcements`, `/admin/announcements/:id`)

| Route                                       | Quyền                  | Ghi chú                                                     |
| ------------------------------------------- | ---------------------- | ----------------------------------------------------------- |
| `GET /admin/events/:eventId/announcements`  | `ANNOUNCEMENTS_LIST`   | Mảng theo thứ tự hiển thị, cả tin đang ẩn                   |
| `POST /admin/events/:eventId/announcements` | `ANNOUNCEMENTS_CREATE` | Body có `send_push` để gửi thông báo đẩy ngay sau khi lưu   |
| `PATCH /admin/announcements/:id`            | `ANNOUNCEMENTS_UPDATE` | Sửa trường bất kỳ, gồm `is_visible`, `position` (tính từ 1) |
| `DELETE /admin/announcements/:id`           | `ANNOUNCEMENTS_DELETE` | 204, xóa mềm, đánh lại thứ tự                               |
| `POST /admin/announcements/:id/push`        | `ANNOUNCEMENTS_PUSH`   | Gửi đẩy cho tin chưa gửi được (`NONE` hoặc `FAILED`)        |

Thông báo lưu ở Mongo `competition_content_db` (collection `announcements`), nên **`id` là chuỗi ObjectId 24 ký tự hex**,
không phải số; `/:id` sai dạng → `400 INVALID_ID`.

Body tạo: `{ type?: "SCHEDULE"|"RESULT"|"GENERAL"|"RULE", title, body?, image_url?, athlete_id?, match_id?, is_visible?, position?, send_push? }`.
Response (admin):

```json
{
  "id": "6b102561011e72bdd560b60e",
  "event_id": 6,
  "type": "SCHEDULE",
  "title": "Lịch cân ngày 1",
  "body": "Cân từ 7h00\nMang CCCD",
  "image_url": null,
  "athlete_id": null,
  "match_id": null,
  "created_at": "2026-12-02T13:48:26.000Z",
  "display_order": 0,
  "is_visible": true,
  "push_status": "SENT",
  "pushed_at": "2026-12-02T13:48:26.000Z",
  "updated_at": "2026-12-02T13:48:26.000Z"
}
```

Luật:

- Cần nội dung chữ hoặc ảnh → `400 ANNOUNCEMENT_EMPTY`.
- `athlete_id`, `match_id` không bắt buộc (`null` là bỏ gắn), có ở cả API công khai: `404 ATHLETE_NOT_FOUND`,
  `404 MATCH_NOT_FOUND`, trận khác giải → `400 MATCH_EVENT_MISMATCH`.
- Gửi đẩy chỉ khi tin đang hiện **và** giải `is_public` → `409 PUSH_REQUIRES_PUBLIC` (kiểm trước khi lưu).
- Gửi một lần: đã `SENT` thì `409 ANNOUNCEMENT_ALREADY_PUSHED`; sửa tin không tự gửi lại.
- Firebase lỗi thì tin vẫn được lưu, `push_status = FAILED`; BTC bấm gửi lại.

**Cho người làm app mobile** (Firebase Cloud Messaging, không cần đăng nhập):

1. App đăng ký topic `event_<id>` khi fan theo dõi một giải (`FirebaseMessaging.instance.subscribeToTopic("event_6")`),
   bỏ theo dõi thì `unsubscribeFromTopic`.
2. Thông báo đến có `notification.title/body` (hệ điều hành tự hiện) và `data`:
   `{ "type": "ANNOUNCEMENT", "event_id": "6", "announcement_id": "6b102561011e72bdd560b60e", "announcement_type": "SCHEDULE" }`,
   thêm `athlete_id`, `match_id` (chuỗi) khi tin có gắn.
3. Fan bấm vào thông báo → đọc `data.event_id` → gọi `GET /api/competition/public/events/:eventId/announcements`
   và mở tin có `id = data.announcement_id`.

### 4.11 Tải ảnh lên Cloudinary (`/admin/uploads/signature`)

BE không nhận file. FE xin chữ ký rồi tải thẳng lên Cloudinary, lấy `secure_url` điền vào trường ảnh của form
(`poster_url`, `image_url`, `avatar_url`, `cccd_front_url`, `cccd_back_url`, `images`...).

| Method | Path                       | Quyền       |
| ------ | -------------------------- | ----------- |
| POST   | `/admin/uploads/signature` | `ANY_ADMIN` |

Body `{ "kind": "event_poster" | "announcement" | "athlete_avatar" | "athlete_cccd" | "product" | "pro_event_poster" | "pro_fighter_photo" | "banner" }` (kind quyết định thư mục
`vimma/...` ở Cloudinary). Trả 200:

```json
{
  "upload_url": "https://api.cloudinary.com/v1_1/<cloud>/image/upload",
  "api_key": "...",
  "timestamp": 1700000000,
  "folder": "vimma/events",
  "allowed_formats": "jpg,jpeg,png,webp",
  "signature": "<sha1 hex>",
  "max_bytes": 4194304
}
```

FE gửi `multipart/form-data` tới `upload_url` gồm `file`, `api_key`, `timestamp`, `folder`, `allowed_formats`, `signature`;
Cloudinary trả `secure_url`. Chữ ký ký `allowed_formats`, `folder`, `timestamp` nên không đổi được thư mục hay đuôi file.
Lỗi: `400` kind sai; `503 UPLOAD_NOT_CONFIGURED` khi chưa đặt `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET` cho competition.

## 5. Endpoint công khai (không cần token)

Chỉ thấy giải có `is_public = true`. Giải ẩn hoặc không có đều trả `404 EVENT_NOT_FOUND` (không lộ giải ẩn có tồn tại).

| Route                                       | Trả                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /public/events`                        | Mảng giải đang hiện, bắt đầu muộn nhất trước (không phân trang)                        |
| `GET /public/events/:id`                    | Một giải                                                                               |
| `GET /public/events/:eventId/categories`    | Mảng hạng mục của giải, đã sắp (cùng dạng mục 4.5)                                     |
| `GET /public/events/:eventId/announcements` | Tin đang hiện của giải, theo thứ tự hiển thị (không có `push_status`, `is_visible`)    |
| `GET /public/events/:eventId/schedule`      | Lịch thi đấu đã công bố: ngày → sàn → trận (mục 5.1)                                   |
| `GET /public/events/:eventId/results`       | Kết quả, tổng sắp: cùng dạng `GET /admin/events/:eventId/results`                      |
| `GET /public/categories/:id/bracket`        | Sơ đồ cùng dạng route admin; chưa công bố hoặc giải ẩn thì body rỗng, không có thì 404 |
| `GET /public/home`                          | Dữ liệu gom cho trang chủ app (mục 5.2), luôn 200                                      |
| `GET /public/banners`                       | Banner đang hiện trên trang chủ (mục 5.3), theo thứ tự hiển thị                        |
| `GET /public/videos`                        | Thư viện video, phân trang (mục 5.4)                                                   |
| `POST /public/videos/:id/view`              | Cộng một lượt xem, 204 (mục 5.4)                                                       |

```json
{
  "id": 1,
  "name": "Giải Thử Nghiệm 64910",
  "start_time": "2027-03-14T01:00:00.000Z",
  "location_name": "Nhà thi đấu Phú Thọ",
  "location_address": "1 Lữ Gia, Q11",
  "poster_url": null,
  "status": "UPCOMING",
  "registration_open_at": "2027-01-10T01:00:00.000Z",
  "registration_close_at": "2027-03-10T16:59:00.000Z",
  "category_count": 3,
  "schedule_published_at": null
}
```

Bản công khai không có `is_public`, `created_at`, `updated_at`. Hạng mục công khai có `bracket` nhưng không có `total`,
`approved`, `pending`, `progress`. Lịch, sơ đồ, kết quả công khai có route riêng: `GET /public/events/:eventId/schedule`
(mục 5.1), `GET /public/categories/:id/bracket`, `GET /public/events/:eventId/results`.

### 5.1 Lịch thi đấu đã công bố

`GET /public/events/:eventId/schedule` chỉ trả lịch đã công bố (cột `slot_id`, không phải bảng nháp), không cần token.
Giải ẩn hoặc không có trả `404 EVENT_NOT_FOUND`. Giải chưa công bố lần nào trả `not_published: true`, `days: []`.

- Ngày xếp tăng dần; sàn theo `display_order` rồi `id`; trận theo hàng chờ. Chỉ ngày có ít nhất một sàn.
- `time`: giờ bắt đầu dự kiến của trận (đã tính trễ và nghỉ); `end_time`: giờ bắt đầu dự kiến của trận cuối cộng
  `match_minutes` (sàn không có trận thì bằng `start_time`).
- Góc chưa có người: `red`/`blue` là `null`, `red_feeder_bout`/`blue_feeder_bout` là số trận nguồn ("Thắng trận #x"),
  `null` nếu trận nguồn chưa có số. Góc đã có người thì số trận nguồn là `null`.
- `live_match_ids`: id các trận đang đấu (`status = FIGHTING`).
- `age_group`: nhãn nhóm tuổi như CMS (`U14`, `U16`, `U18`, `O18`, `Mọi lứa`, hoặc khoảng tuổi như `16– tuổi`).
- Trận BYE không có sàn nên không có trong lịch.

```json
{
  "event": {
    "id": 9,
    "name": "Đại hội Thể thao toàn quốc lần thứ X năm 2026 - Môn Jujitsu",
    "start_time": "2026-11-22T01:00:00.000Z",
    "status": "UPCOMING",
    "schedule_published_at": "2026-12-09T08:07:23.020Z"
  },
  "not_published": false,
  "live_match_ids": [],
  "days": [
    {
      "day": 1,
      "date": "2026-11-22",
      "slots": [
        {
          "id": 9,
          "name": "Sàn 1 - Buổi Chiều",
          "start_time": "14:30",
          "end_time": "18:30",
          "match_minutes": 15,
          "matches": [
            {
              "id": 64,
              "bout": 1,
              "round_label": "Tứ kết",
              "category_name": "Jiu-Jitsu Gi Nam 62kg",
              "discipline": "Jiu-Jitsu Gi",
              "gender": "M",
              "weight_class": "62",
              "age_group": "16– tuổi",
              "status": "FINISHED",
              "time": "14:30",
              "win_corner": "BLUE",
              "result_type": "DECISION",
              "red": {
                "name": "Trần Đức Phúc",
                "year": "2005",
                "club_short": "DNA"
              },
              "blue": {
                "name": "Ngô Xuân Tùng",
                "year": "2009",
                "club_short": "KHO"
              },
              "red_feeder_bout": null,
              "blue_feeder_bout": null
            }
          ]
        }
      ]
    }
  ]
}
```

### 5.2 Trang chủ app (`GET /public/home`)

Một request lấy đủ dữ liệu màn Home của app khán giả, không cần token. Chỉ lấy dữ liệu của giải `is_public`. Response
có header `Cache-Control: public, max-age=60`; BE cũng giữ feed trong process 60 giây nên dữ liệu mới có thể trễ tối đa
1 phút. Ví dụ dựng theo code:

```json
{
  "upcoming_event": {
    "id": 15,
    "name": "Giải Jujitsu mở rộng Cúp Sông Hàn 2027",
    "status": "UPCOMING",
    "start_time": "2027-01-14T01:00:00.000Z",
    "location_name": "Cung thể thao Tiên Sơn",
    "location_address": "Đà Nẵng",
    "poster_url": null
  },
  "recent_recap": {
    "event_id": 9,
    "name": "Giải vô địch Jujitsu các CLB miền Trung 2026",
    "start_time": "2026-12-05T01:00:00.000Z",
    "standings": [
      {
        "rank": 1,
        "name": "CLB Jujitsu Hải Châu",
        "short_name": "HCH",
        "gold": 1,
        "silver": 1,
        "bronze": 0
      }
    ]
  },
  "athlete_spotlight": {
    "id": 41,
    "full_name": "Nguyễn Văn An",
    "club_name": "CLB Jujitsu Hải Châu",
    "avatar_url": null,
    "gold_medals": 1,
    "finished_matches": 2,
    "first_year": 2026
  },
  "featured_videos": [
    {
      "id": "65f0c0ffee0000000000000b",
      "title": "Chung kết Newaza 62kg",
      "url": "https://youtu.be/…",
      "youtube_id": "…",
      "thumbnail_url": "https://i.ytimg.com/vi/…/hqdefault.jpg",
      "view_count": 0,
      "event_id": 9
    }
  ],
  "news": [
    {
      "id": "65f0c0ffee0000000000000c",
      "event_id": 9,
      "type": "RESULT",
      "title": "Kết quả ngày thi đấu",
      "body": "…",
      "image_url": null,
      "athlete_id": null,
      "match_id": null,
      "created_at": "2026-12-05T10:00:00.000Z"
    }
  ]
}
```

| Trường              | Luật chọn                                                                                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `upcoming_event`    | Giải `LIVE` bắt đầu muộn nhất; không có thì giải `UPCOMING` có `start_time` từ bây giờ, gần nhất. Không có → `null`                                                                                                        |
| `recent_recap`      | Giải `ENDED` bắt đầu muộn nhất, 3 CLB đầu bảng tổng sắp (`rank` từ 1). Không có giải hoặc chưa có huy chương → `null`                                                                                                      |
| `athlete_spotlight` | VĐV giành HCV ở hạng mục đầu tiên có HCV của giải trong `recent_recap`; số HCV, số trận đã đấu, năm thi đầu tính theo hồ sơ VĐV công khai (mục hồ sơ VĐV, có thể khác bục trao giải khi BTC điều chỉnh). Không có → `null` |
| `featured_videos`   | Tối đa 3 video nổi bật đang hiện, không gắn giải hoặc gắn giải công khai, theo thứ tự hiển thị                                                                                                                             |
| `news`              | Tối đa 3 tin đang hiện mới nhất của các giải công khai                                                                                                                                                                     |

Phần nào lỗi riêng (DB, Mongo) thì trả `null` hoặc `[]`, các phần khác vẫn có, HTTP vẫn 200. Không bao giờ trả CCCD,
ngày sinh của VĐV.

### 5.3 Banner trang chủ (`GET /public/banners`, CMS `/admin/banners`)

`GET /public/banners` trả mảng banner đang bật, đã tới `starts_at` (hoặc không đặt) và chưa tới `ends_at` (hoặc không
đặt), theo `display_order`. BE không cache, nên tắt trên CMS là mất ngay.

```json
[
  {
    "id": "65f0c0ffee0000000000b001",
    "title": "Giải vô địch toàn quốc 2027",
    "image_url": "https://res.cloudinary.com/<cloud>/image/upload/v1/vimma/banners/abc.jpg",
    "link_url": "/giai/9",
    "display_order": 0
  }
]
```

`link_url` là `null` (banner không bấm được), link `https://…`, hoặc đường dẫn trong app/web: `/giai/:id`, `/vdv/:id`,
`/cua-hang`, `/video`. App đổi đường dẫn sang màn tương ứng.

CMS `GET /admin/banners` trả mọi banner (cả banner tắt, hết hạn), thêm `is_active`, `starts_at`, `ends_at`,
`created_at`, `updated_at`. `POST` nhận `title`, `image_url` (bắt buộc, `https://`, tải lên với `kind=banner`),
`link_url`, `is_active`, `starts_at`, `ends_at`, `position` (tính từ 1, không gửi thì xếp cuối). `PATCH /:id` nhận các
trường đó (null ở `link_url`, `starts_at`, `ends_at` là xóa giá trị); `position` dùng để đổi thứ tự. `DELETE /:id` trả 204.

### 5.4 Thư viện video (`GET /public/videos`, `POST /public/videos/:id/view`)

Chỉ có video đang hiện, không gắn giải hoặc gắn giải `is_public`. Sắp: nổi bật trước, rồi thứ tự hiển thị trên CMS, rồi mới
đăng trước.

| Query           | Ghi chú                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------- |
| `page`, `limit` | Mặc định 1 và 20, `limit` tối đa 100                                                         |
| `event_id`      | Video gắn giải; giải ẩn hoặc không có → danh sách rỗng (không 404)                           |
| `athlete_id`    | Video gắn VĐV                                                                                |
| `category`      | Khớp đúng tên nhóm. CMS dùng: `Full fight`, `Highlight`, `Hướng dẫn`, `Phỏng vấn`, `Faceoff` |
| `featured`      | `true` chỉ video nổi bật, `false` chỉ video thường                                           |

```json
{
  "items": [
    {
      "id": "65f0c0ffee0000000000000b",
      "title": "Chung kết nogi nam -56kg",
      "url": "https://www.youtube.com/watch?v=AvdSXJvzz5Y",
      "youtube_id": "AvdSXJvzz5Y",
      "thumbnail_url": "https://i.ytimg.com/vi/AvdSXJvzz5Y/hqdefault.jpg",
      "category": "Full fight",
      "is_featured": false,
      "view_count": 0,
      "event_id": 41,
      "athlete_id": null,
      "match_id": 351,
      "match_label": "#1 · Jiu-Jitsu NoGi Nam 77kg",
      "created_at": "2026-12-20T17:00:00.000Z"
    }
  ],
  "total": 5,
  "page": 1,
  "limit": 20
}
```

Phát bằng player YouTube nhúng: `https://www.youtube-nocookie.com/embed/<youtube_id>`. `match_id` là số như id trận ở các
API khác. `match_label` là nhãn trận để hiện, `null` khi không gắn trận hoặc trận đã bị xóa. BE không có thời lượng video.

`POST /public/videos/:id/view` không có body, trả 204; gọi một lần mỗi khi fan mở video. `400 INVALID_ID` khi id không phải
ObjectId, `404 VIDEO_NOT_FOUND` khi fan không xem được video đó. BE không chống bấm lặp.

## 6. Mã lỗi

FE đổi `message` (chữ hoa) sang câu tiếng Việt. Gợi ý nội dung:

| Mã                            | HTTP | Khi nào                                                                                            | Gợi ý câu hiện                                                           |
| ----------------------------- | ---- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `INVALID_ID`                  | 400  | Id trên đường dẫn không phải số nguyên dương                                                       | Mã không hợp lệ.                                                         |
| `EMPTY_UPDATE`                | 400  | PATCH không có trường nào                                                                          | Chưa có thay đổi nào để lưu.                                             |
| `BANNER_INVALID_PERIOD`       | 400  | Banner có `ends_at` không sau `starts_at`                                                          | Thời điểm kết thúc phải sau thời điểm bắt đầu.                           |
| `BANNER_NOT_FOUND`            | 404  | Banner không có hoặc đã xóa                                                                        | Không tìm thấy banner.                                                   |
| `REGISTRATION_WINDOW_INVALID` | 400  | Mốc đóng đăng ký không sau mốc mở                                                                  | Thời điểm đóng đăng ký phải sau thời điểm mở.                            |
| `AGE_RANGE_INVALID`           | 400  | `age_min` lớn hơn `age_max`                                                                        | Tuổi tối thiểu không được lớn hơn tuổi tối đa.                           |
| `DISCIPLINE_INACTIVE`         | 400  | Chọn loại hình đang tắt                                                                            | Loại hình này đang tắt, chọn loại hình khác.                             |
| `ATHLETE_INACTIVE`            | 400  | Đăng ký VĐV đang ngừng hoạt động                                                                   | VĐV đang ngừng hoạt động, không đăng ký được.                            |
| `ATHLETE_DOB_REQUIRED`        | 400  | Hạng mục giới hạn tuổi mà VĐV chưa có ngày sinh                                                    | VĐV chưa có ngày sinh nên không xét được độ tuổi.                        |
| `GENDER_MISMATCH`             | 400  | Giới tính VĐV không khớp hạng mục (đăng ký, sửa bản chụp)                                          | Giới tính của VĐV không phù hợp với nội dung này.                        |
| `AGE_OUT_OF_RANGE`            | 400  | Tuổi (năm bắt đầu giải − năm sinh) ngoài khoảng của hạng mục                                       | VĐV không thuộc độ tuổi của nội dung này.                                |
| `CATEGORY_TYPE_MISMATCH`      | 400  | Đăng ký cá nhân vào hạng mục đồng đội hoặc ngược lại                                               | Nội dung này không nhận hình thức đăng ký đã chọn.                       |
| `TEAM_MEMBERS_INVALID`        | 400  | Thành viên đội trùng nhau hoặc trùng trưởng đội                                                    | Danh sách thành viên của đội bị trùng.                                   |
| `TEAM_CLUB_MISMATCH`          | 400  | Thành viên khác CLB với trưởng đội                                                                 | Thành viên phải cùng CLB với trưởng đội.                                 |
| `REGISTRATION_IS_TEAM_MEMBER` | 400  | Thao tác theo id hồ sơ của thành viên đội                                                          | Hãy thao tác trên hồ sơ của trưởng đội.                                  |
| `NOT_ENOUGH_ENTRIES`          | 400  | Bốc thăm, bốc lại, xếp tay khi có dưới 2 hồ sơ đã duyệt                                            | Cần ít nhất 2 VĐV đã duyệt để lập sơ đồ.                                 |
| `TOO_MANY_ENTRIES`            | 400  | Có quá 256 hồ sơ đã duyệt                                                                          | Có quá nhiều VĐV (tối đa 256) để lập sơ đồ.                              |
| `INVALID_SLOTS`               | 400  | Xếp tay: `slots` sai cỡ nhánh, lệch hồ sơ đã duyệt hoặc có cặp cả hai ô BYE                        | Thứ tự xếp tay không hợp lệ.                                             |
| `NOT_KNOCKOUT`                | 400  | Xếp tay cho hạng mục không phải loại trực tiếp                                                     | Chỉ xếp tay được sơ đồ loại trực tiếp.                                   |
| `NOT_ROUND_ROBIN`             | 400  | Đổi góc ở hạng mục không phải vòng tròn                                                            | Chỉ đổi góc được ở sơ đồ vòng tròn.                                      |
| `MATCH_NOT_SWAPPABLE`         | 400  | Trận không thuộc hạng mục hoặc không còn chờ đấu                                                   | Có trận không đổi góc được (đã đấu hoặc không thuộc nội dung).           |
| `DAYS_INVALID`                | 400  | `days` trùng số ngày, trùng ngày lịch, hoặc ngày lịch không có thật                                | Danh sách ngày thi đấu không hợp lệ.                                     |
| `DAY_NOT_FOUND`               | 400  | Công bố `scope: "day"` với `day` không có trong `board.days`                                       | Ngày cần công bố không có trong bảng xếp sàn.                            |
| `SLOT_DAY_INVALID`            | 400  | Sàn có `day` không nằm trong `days`                                                                | Ngày của sàn chưa được khai báo.                                         |
| `MATCH_DUPLICATED_IN_BOARD`   | 400  | Một trận nằm trong hàng chờ nhiều lần                                                              | Một trận bị xếp trùng trong bảng xếp sàn.                                |
| `MATCH_NOT_SCHEDULABLE`       | 400  | Trận trong hàng chờ không thuộc giải, là trận BYE hoặc hạng mục chưa công bố sơ đồ                 | Có trận chưa xếp sàn được (BYE hoặc sơ đồ chưa công bố).                 |
| `ANNOUNCEMENT_EMPTY`          | 400  | Thông báo không có chữ lẫn ảnh                                                                     | Cần ít nhất nội dung chữ hoặc một ảnh.                                   |
| `UNAUTHORIZED`                | 401  | Thiếu hoặc sai token                                                                               | (FE đã xử lý: refresh rồi gửi lại)                                       |
| `FORBIDDEN`                   | 403  | Tài khoản fan vào route admin                                                                      | Bạn không có quyền vào khu này.                                          |
| `PERMISSION_DENIED`           | 403  | Admin chưa được gán quyền của route                                                                | Tài khoản chưa được cấp quyền thao tác này.                              |
| `CLUB_NOT_FOUND`              | 404  | CLB không có hoặc đã xóa                                                                           | Không tìm thấy CLB.                                                      |
| `ATHLETE_NOT_FOUND`           | 404  |                                                                                                    | Không tìm thấy VĐV.                                                      |
| `DISCIPLINE_NOT_FOUND`        | 404  |                                                                                                    | Không tìm thấy loại hình.                                                |
| `EVENT_NOT_FOUND`             | 404  | Cũng khi giải ẩn ở route công khai                                                                 | Không tìm thấy giải.                                                     |
| `CATEGORY_NOT_FOUND`          | 404  |                                                                                                    | Không tìm thấy nội dung.                                                 |
| `REGISTRATION_NOT_FOUND`      | 404  |                                                                                                    | Không tìm thấy hồ sơ đăng ký.                                            |
| `BRACKET_NOT_FOUND`           | 404  | Bốc lại khi hạng mục chưa có sơ đồ                                                                 | Nội dung này chưa có sơ đồ.                                              |
| `MATCH_NOT_FOUND`             | 404  |                                                                                                    | Không tìm thấy trận đấu.                                                 |
| `MATCH_EVENT_MISMATCH`        | 400  | Gắn video, thông báo với trận của giải khác                                                        | Trận này không thuộc giải đã chọn.                                       |
| `SLOT_NOT_FOUND`              | 404  | `id` sàn không thuộc giải, hoặc gửi hai lần                                                        | Không tìm thấy sàn.                                                      |
| `ANNOUNCEMENT_NOT_FOUND`      | 404  |                                                                                                    | Không tìm thấy thông báo.                                                |
| `CLUB_SHORT_NAME_EXISTS`      | 409  | Tên viết tắt trùng CLB khác                                                                        | Tên viết tắt đã có CLB khác dùng.                                        |
| `CLUB_IN_USE`                 | 409  | Xóa CLB còn VĐV                                                                                    | CLB còn hồ sơ VĐV nên không xóa được.                                    |
| `DISCIPLINE_CODE_EXISTS`      | 409  | Mã loại hình trùng                                                                                 | Mã loại hình đã tồn tại.                                                 |
| `DISCIPLINE_IN_USE`           | 409  | Xóa loại hình còn hạng mục dùng                                                                    | Loại hình còn nội dung đang dùng, hãy tắt thay vì xóa.                   |
| `EVENT_NAME_EXISTS`           | 409  | Tên giải trùng giải chưa xóa                                                                       | Đã có giải trùng tên.                                                    |
| `EVENT_HAS_CATEGORIES`        | 409  | Xóa giải còn hạng mục                                                                              | Giải còn nội dung thi đấu, xóa các nội dung trước.                       |
| `CATEGORY_NAME_EXISTS`        | 409  | Tên hạng mục trùng trong giải (cũng là `reason` của `failed`)                                      | Trùng tên nội dung đã có trong giải.                                     |
| `CATEGORY_LOCKED`             | 409  | Đổi loại hình khi đã khóa danh sách; đăng ký, duyệt, từ chối hồ sơ ở hạng mục đã khóa              | Nội dung đã khóa danh sách, mở khóa trước khi thực hiện.                 |
| `ATHLETE_IN_USE`              | 409  | Xóa VĐV còn hồ sơ đăng ký giải chưa xóa                                                            | VĐV đã đăng ký giải nên không xóa được, hãy chuyển sang Ngừng hoạt động. |
| `CATEGORY_IN_USE`             | 409  | Xóa hạng mục, hoặc đổi `type`/loại hình/giới tính/tuổi khi còn hồ sơ đăng ký chưa xóa              | Nội dung đã có VĐV đăng ký, gỡ hết hồ sơ trước.                          |
| `CATEGORY_HAS_BRACKET`        | 409  | Mở khóa, hoặc đổi `type`/`bracket_type`/loại hình, khi hạng mục đã có sơ đồ                        | Nội dung đã có sơ đồ nên không thực hiện được.                           |
| `CATEGORY_NOT_LOCKED`         | 409  | Bốc thăm khi hạng mục chưa khóa danh sách                                                          | Hãy khóa danh sách nội dung trước khi bốc thăm.                          |
| `ALREADY_REGISTERED`          | 409  | VĐV đã có hồ sơ (chưa xóa) ở hạng mục này                                                          | VĐV đã đăng ký nội dung này.                                             |
| `EVENT_ENDED`                 | 409  | Đăng ký, duyệt, bốc thăm, bốc lại, xếp tay, lưu hoặc công bố lịch khi giải đã `ENDED`              | Giải đã kết thúc.                                                        |
| `REGISTRATION_STATUS_INVALID` | 409  | Trạng thái hiện tại của hồ sơ không cho thao tác (vd. hủy hồ sơ đã duyệt)                          | Trạng thái hồ sơ không cho phép thao tác này.                            |
| `REGISTRATION_IN_BRACKET`     | 409  | Gỡ hồ sơ đang là góc của một trận                                                                  | Hồ sơ đã nằm trong sơ đồ nên không gỡ được.                              |
| `BRACKET_PUBLISHED`           | 409  | Bốc thăm khi sơ đồ đã công bố (dùng bốc lại)                                                       | Sơ đồ đã công bố, hãy dùng "Bốc lại".                                    |
| `BRACKET_NOT_DRAFT`           | 409  | Công bố hoặc xếp tay khi sơ đồ không ở trạng thái nháp                                             | Sơ đồ không ở trạng thái nháp.                                           |
| `BRACKET_HAS_RESULTS`         | 409  | Bốc lại hoặc xếp tay khi đã có trận đang đấu hoặc đã xong                                          | Sơ đồ đã có trận thi đấu nên không bốc lại được.                         |
| `BRACKET_SCHEDULED`           | 409  | Bốc thăm (có trận trong lịch nháp), bốc lại hoặc xếp tay (có trận trong lịch nháp hoặc đã công bố) | Có trận của nội dung này đang nằm trong lịch, hãy gỡ khỏi lịch trước.    |
| `BRACKET_NOT_PUBLISHED`       | 409  | Ghi kết quả khi sơ đồ chưa công bố                                                                 | Sơ đồ chưa công bố nên chưa ghi kết quả được.                            |
| `MATCH_IS_BYE`                | 409  | Ghi kết quả cho trận miễn đấu                                                                      | Trận miễn đấu không có kết quả.                                          |
| `MATCH_NOT_READY`             | 409  | Ghi kết quả khi trận còn thiếu một góc                                                             | Trận chưa đủ hai VĐV (đang chờ kết quả trận trước).                      |
| `NEXT_MATCH_STARTED`          | 409  | Sửa kết quả mà làm đổi người ở trận kế đã đấu hoặc đang đấu                                        | Trận kế tiếp đã bắt đầu nên không đổi được kết quả này.                  |
| `SLOT_STARTED`                | 409  | Sửa sàn đã có trận đang đấu hoặc đã đấu ngoài việc đổi tên                                         | Sàn đã bắt đầu thi đấu, chỉ đổi được tên sàn.                            |
| `SLOT_IN_USE`                 | 409  | Xóa sàn hoặc đổi ngày của sàn còn trận đã công bố                                                  | Sàn còn trận trong lịch đã công bố, không xóa hay đổi ngày được.         |
| `QUEUE_POSITION_CONFLICT`     | 409  | Công bố làm hai trận trùng sàn và vị trí hàng chờ                                                  | Hai trận bị trùng vị trí trên cùng một sàn.                              |
| `PUSH_REQUIRES_PUBLIC`        | 409  | Gửi đẩy khi tin đang ẩn hoặc giải đang ẩn                                                          | Chỉ gửi đẩy khi thông báo đang hiển thị và giải công khai.               |
| `ANNOUNCEMENT_ALREADY_PUSHED` | 409  | Gửi đẩy tin đã gửi thành công                                                                      | Thông báo này đã được gửi đẩy rồi.                                       |

Mã lỗi của các lệnh TCP, tin RabbitMQ mà scoring gọi (S1, gói ngày, E1) ở mục 12.

## 7. Đổi từ mock FE sang BE

Các file cần sửa nằm ở `src/api/competition/` (và route mock tương ứng khi còn dùng). BE không sửa gì của FE. Các hàm
đăng ký, sơ đồ, trận, lịch (bảng thứ hai bên dưới) FE đã nối BE thật.

| Hàm FE (mock)                                                          | Đổi thành                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `listClubs()` `GET /units`                                             | `GET /admin/clubs`                                                                                        |
| `saveClub(null, i)` `POST /units`                                      | `POST /admin/clubs` (body snake_case)                                                                     |
| `saveClub(id, i)` `PUT /units/:id`                                     | `PATCH /admin/clubs/:id`                                                                                  |
| `deleteClub(id)`                                                       | `DELETE /admin/clubs/:id`                                                                                 |
| `listAthletes(unitId?)` `GET /athletes`                                | `GET /admin/athletes?club_id=` — **phân trang**                                                           |
| `saveAthlete(unitId, null, i)` `POST /units/:id/athletes`              | `POST /admin/athletes` với `club_id` trong body                                                           |
| `saveAthlete(_, id, i)` `PUT /athletes/:id`                            | `PATCH /admin/athletes/:id` (không gửi `club_id`)                                                         |
| `deleteAthlete(id)`                                                    | `DELETE /admin/athletes/:id`                                                                              |
| `listDisciplines()`                                                    | `GET /admin/disciplines`                                                                                  |
| `saveDiscipline(null\|id, i)`                                          | `POST /admin/disciplines` hoặc `PATCH /admin/disciplines/:id`                                             |
| `setDisciplineActive(id, a)`                                           | `PATCH /admin/disciplines/:id` `{ is_active }`                                                            |
| `deleteDiscipline(id)`                                                 | `DELETE /admin/disciplines/:id`                                                                           |
| `listEvents()` `GET /events`                                           | `GET /admin/events` — **phân trang**, trả `{ items, ... }`                                                |
| `saveEvent(null, i)` `POST /events`                                    | `POST /admin/events`                                                                                      |
| `saveEvent(id, i)` `PUT /events/:id`                                   | `PATCH /admin/events/:id`                                                                                 |
| `setHiddenFromPublic(id, h)`                                           | `PATCH /admin/events/:id` `{ is_public: !h }`                                                             |
| `endEvent(id)`                                                         | `PATCH /admin/events/:id` `{ status: "ENDED" }`                                                           |
| `deleteEvent(id)`                                                      | `DELETE /admin/events/:id`                                                                                |
| `listCategories(eventId)`                                              | `GET /admin/events/:eventId/categories`                                                                   |
| `getCategory(id)`                                                      | `GET /admin/categories/:id`                                                                               |
| `createCategories(eventId, spec, rows)`                                | `POST /admin/events/:eventId/categories/bulk`                                                             |
| `updateCategory(id, i)` `PUT`                                          | `PATCH /admin/categories/:id` (không gửi `isLocked`)                                                      |
| `setCategoryLocked(id, true\|false)`                                   | `POST /admin/categories/:id/lock` hoặc `/unlock`                                                          |
| `deleteCategory(id)`                                                   | `DELETE /admin/categories/:id`                                                                            |
| `listPublicEvents()`, `getPublicEvent(id)`, `listPublicCategories(id)` | `GET /public/events`, `/public/events/:id`, `/public/events/:id/categories` (đổi tên trường như bên dưới) |

### Đăng ký, sơ đồ, trận, lịch (đã nối BE thật)

Các hàm trong `registrations.ts`, `entries.ts`, `brackets.ts`, `matches.ts`, `schedule.ts` của `src/api/competition/`:

| Hàm FE                                                 | Route BE                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `listRegistrations(eventId)`                           | `GET /admin/events/:eventId/registrations`                                      |
| `approveRegistration(id)`                              | `POST /admin/registrations/:id/approve`                                         |
| `rejectRegistration(id)`                               | `POST /admin/registrations/:id/reject`                                          |
| `disqualifyRegistration(id)`                           | `POST /admin/registrations/:id/disqualify`                                      |
| `removeRegistration(id, reason)`                       | `DELETE /admin/registrations/:id` với body `{ reason }`                         |
| `approveAllPending(eventId)`                           | `POST /admin/events/:eventId/registrations/approve-all` → `{ approved, total }` |
| `updateSnapshot(id, snapshot)`                         | `PATCH /admin/registrations/:id/snapshot`                                       |
| `listClubEntries(eventId, unitId)`                     | `GET /admin/events/:eventId/clubs/:clubId/registrations`                        |
| `listAthleteEntries(eventId, unitId)`                  | `GET /admin/events/:eventId/clubs/:clubId/athlete-entries`                      |
| `registerIndividual(eventId, categoryId, athleteId)`   | `POST /admin/events/:eventId/registrations/individual`                          |
| `registerTeam(eventId, categoryId, leadId, memberIds)` | `POST /admin/events/:eventId/registrations/team`                                |
| `cancelEntry(id)`                                      | `DELETE /admin/registrations/:id/cancel`                                        |
| `getBracket(categoryId)`                               | `GET /admin/categories/:id/bracket` (chưa bốc: thân rỗng, FE nhận `null`)       |
| `getBracketSetup(categoryId)`                          | `GET /admin/categories/:id/bracket/setup`                                       |
| `createBracket(categoryId, { type, avoidSameClub })`   | `POST /admin/categories/:id/bracket` với `{ type, avoid_same_club }`            |
| `redrawBracket(categoryId)`                            | `POST /admin/categories/:id/bracket/redraw`                                     |
| `publishBracket(categoryId)`                           | `POST /admin/categories/:id/bracket/publish`                                    |
| `saveKnockoutSlots(categoryId, slots)`                 | `PUT /admin/categories/:id/bracket/slots` với `{ slots }`                       |
| `swapRoundRobinCorners(categoryId, matchIds)`          | `PUT /admin/categories/:id/bracket/corners` với `{ match_ids }` (đổi sang số)   |
| `saveMedalAdjustments(categoryId, rows)`               | `PUT /admin/categories/:id/medals` với `{ rows }` (`getMedalAdjustments`: GET)  |
| `listMatches(eventId, { publishedOnly })`              | `GET /admin/events/:eventId/matches` (`?published=1` khi `publishedOnly`)       |
| `getMatch(id)`                                         | `GET /admin/matches/:id`                                                        |
| `recordResult(id, input)`                              | `PUT /admin/matches/:id/result` → `{ notices }`                                 |
| `listDays(eventId)`                                    | `GET /admin/events/:eventId/days`                                               |
| `getSchedule(eventId)`                                 | `GET /admin/events/:eventId/schedule`                                           |
| `saveSchedule(eventId, board)`                         | `PUT /admin/events/:eventId/schedule` → bảng đã lưu và `warnings`               |
| `publishSchedule(eventId, board, scope, day)`          | `POST /admin/events/:eventId/schedule/publish` với `{ board, scope, day }`      |

### Đổi tên trường

| FE (camelCase)                                                                                            | BE (snake_case)                                                                                                      | Ghi chú                                                                     |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `shortName`, `contactName`, `contactPhone`, `activeAthletes`                                              | `short_name`, `contact_name`, `contact_phone`, `active_athletes`                                                     | CLB                                                                         |
| `unitId`, `unitName`                                                                                      | `club_id`, `club_name`                                                                                               | VĐV                                                                         |
| `fullName`, `cccdFront`, `cccdBack`, `avatar`, `isActive`                                                 | `full_name`, `cccd_front_url`, `cccd_back_url`, `avatar_url`, `is_active`                                            | VĐV                                                                         |
| `startTime`, `locationName`, `locationAddress`, `posterUrl`                                               | `start_time`, `location_name`, `location_address`, `poster_url`                                                      | Giải                                                                        |
| `registrationOpenAt`, `registrationCloseAt`, `categoryCount`                                              | `registration_open_at`, `registration_close_at`, `category_count`                                                    | Giải                                                                        |
| `hiddenFromPublic`                                                                                        | `is_public` (**đảo**: `hiddenFromPublic = !is_public`)                                                               | Giải                                                                        |
| `eventId`, `disciplineId`, `disciplineName`, `weightClass`                                                | `event_id`, `discipline_id`, `discipline_name`, `weight_class`                                                       | Hạng mục                                                                    |
| `ageMin`, `ageMax`, `ageGroup`, `bracketType`, `maxParticipants`, `isLocked`                              | `age_min`, `age_max`, `age_group`, `bracket_type`, `max_participants`, `is_locked`                                   | Hạng mục                                                                    |
| `shortCode`, `displayOrder`, `usedBy`                                                                     | `short_code`, `display_order`, `used_by`                                                                             | Loại hình                                                                   |
| `schedulePublishedAt`                                                                                     | `schedule_published_at`                                                                                              | Giải                                                                        |
| `eventStart`, `registeredAt`, `isTeam`, `unit`, `otherEntries`                                            | `event_start`, `registered_at`, `is_team`, `club`, `other_entries`                                                   | Hồ sơ đăng ký                                                               |
| `fullName`, `cccdFront`, `cccdBack`, `avatar` (trong `athlete`, `members`)                                | `full_name`, `cccd_front_url`, `cccd_back_url`, `avatar_url`                                                         | Hồ sơ đăng ký (bản chụp VĐV)                                                |
| `category.kg`                                                                                             | `category.weight_class` (`parseFloat`)                                                                               | Hồ sơ đăng ký                                                               |
| `removedReason`; `removedBy`                                                                              | `removed_reason`; **không có** (FE tự ghi "Ban tổ chức")                                                             | Hồ sơ của CLB                                                               |
| `registrationId`, `athleteId`, `categoryId`, `isLead`, `isTeamCategory`                                   | `registration_id`, `athlete_id`, `category_id`, `is_lead`, `is_team_category`                                        | `athlete-entries`                                                           |
| `entryId`, `unit`, `unitShort`, `unitId`                                                                  | `registration_id`, `club`, `club_short`, `club_id`                                                                   | Sơ đồ (`participants`); góc của trận chỉ có `club`, `club_short`, `club_id` |
| `finalFighting`, `sameClubPairs`, `clubCount`, `avoidSameClub`                                            | `final_fighting`, `same_club_pairs`, `club_count`, `avoid_same_club`                                                 | Sơ đồ                                                                       |
| `champion.unit`                                                                                           | `champion.club`                                                                                                      | Sơ đồ                                                                       |
| `categoryName`, `categoryGender`, `categoryAgeGroup`, `categoryPublished`, `categoryBracket`              | `category_name`, `category_gender`, `category_age_group`, `category_published`, `category_bracket`                   | Trận                                                                        |
| `bracketRounds`, `roundNumber`, `roundLabel`, `roundRobin`, `queuePosition`                               | `bracket_rounds`, `round_number`, `round_label`, `round_robin`, `queue_position`                                     | Trận                                                                        |
| `slotId` (chuỗi), `slotName`                                                                              | `slot_id` (số), `slot_name`                                                                                          | Trận                                                                        |
| `redEntryId`, `blueEntryId`, `redAthleteId`, `blueAthleteId`                                              | `red_registration_id`, `blue_registration_id`, `red_athlete_id`, `blue_athlete_id`                                   | Trận                                                                        |
| `scoreRed`, `scoreBlue`, `resultType`, `resultText`, `winText`                                            | `score_red`, `score_blue`, `result_type`, `result_text`, `win_text`                                                  | Trận                                                                        |
| `winMethod`                                                                                               | `description` (**đổi tên**)                                                                                          | Trận                                                                        |
| `winCorner`, `finishRound`, `finishTime`                                                                  | `win_corner`, `finish_round`, `finish_time`                                                                          | Trận, body `PUT result`                                                     |
| `categoryOrder`, `referee`                                                                                | **không có** (FE tự tính theo thứ tự danh sách; `referee` luôn `null`)                                               | Trận                                                                        |
| `slotId`, `matchMin`, `restMin`, `delayMinutes`, `maxMatches`, `startTime`, `displayOrder`, `publishedAt` | `id`, `match_minutes`, `rest_minutes`, `delay_minutes`, `max_matches`, `start_time`, `display_order`, `published_at` | Sàn (`schedule`)                                                            |
| `id` của giải, hạng mục kiểu `string`                                                                     | `number`                                                                                                             | Đổi kiểu `id`, `eventId`, `categoryId` sang `number`                        |

Cách đơn giản nhất: viết hàm đổi (`toClub`, `toAthleteDTO`, `toEventSummary`...) trong `src/api/competition/*.ts` để các
màn hiện tại vẫn nhận kiểu camelCase cũ, chỉ đổi lớp gọi API.

## 8. Trường FE có mà BE không trả

| Phần                                                                       | Trạng thái                                       | Cách xử lý tạm ở FE                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| `EventSummary.posterWord`                                                  | BE không lưu (chữ dọc trên poster)               | Hằng số hoặc suy từ tên giải                            |
| `EventSummary.bracketCount`                                                | Chưa có (BE không trả `bracket_count`)           | `0`                                                     |
| `CategorySummary.kg`                                                       | Không có                                         | `weight_class ? parseFloat(weight_class) : null`        |
| Bảng xếp hạng trong sơ đồ (`BracketDTO.standings`, `table`)                | Không trả trong route sơ đồ                      | `null`; huy chương lấy ở `/admin/categories/:id/medals` |
| Trọng tài của trận (`MatchDTO.referee`), điểm số (`scoreRed`, `scoreBlue`) | Không trả (BE trả `score_*` = 0; điểm ở scoring) | `null` và `0`                                           |
| Cảnh báo trùng họ tên + năm sinh khi thêm VĐV                              | FE tự làm                                        | BE không kiểm                                           |

Đã có ở BE (không còn là mock): đăng ký, sơ đồ, trận và kết quả, lịch theo sàn, lịch công khai cho fan
(`/public/events/:id/schedule`, mục 5.1), kết quả giải (`/admin/events/:eventId/results`), danh sách VĐV đã duyệt (FE lọc
hồ sơ `CONFIRMED` từ danh sách đăng ký), cân
(`/admin/events/:eventId/weigh-in`), huy chương và điều chỉnh huy chương (`/admin/categories/:id/medals`), tải ảnh
(`POST /admin/uploads/signature`), `schedulePublishedAt`, `CategorySummary` `bracket`, `progress`, `total`, `approved`,
`pending`, và chặn xóa VĐV đã đăng ký giải (`409 ATHLETE_IN_USE`).

### Khác với mock cũ

- **BYE chia đều**: sơ đồ KO của BE chia các ô BYE đều hai nửa sơ đồ (mỗi cặp vòng 1 tối đa một BYE); mock dồn BYE vào các
  cặp đầu.
- **Số trận đánh lại cho cả giải khi công bố lịch**: theo ngày, xen kẽ giữa các sàn theo vị trí hàng chờ; sàn đã bắt đầu giữ
  số cũ (mục 4.9). `bout` là `null` cho tới khi trận nằm trong lịch đã công bố.
- **Kết quả KO không có hòa, không có "không kết quả"**: `win_corner` chỉ `RED` hoặc `BLUE`; `result_type` chỉ `KO`, `TKO`,
  `SUBMISSION`, `DECISION`, `WALKOVER`. Mock có hòa/NC.
- **Bảng nháp và lịch đã công bố tách nhau ở hàng chờ**: `PUT schedule` chỉ ghi hàng chờ nháp; `slot_id`, `queue_position`,
  `bout` của trận chỉ đổi khi `POST schedule/publish`. Thông tin sàn (tên, giờ, ngày lịch) thì áp ngay khi lưu nháp.
- **Hồ sơ đăng ký không có `removed_by`**: danh sách của CLB chỉ có `removed` và `removed_reason`; BE không trả admin đã gỡ.
- **Sơ đồ chưa bốc trả thân rỗng** (không phải `null` hay lỗi 404).

## 9. Thử nhanh bằng curl

```bash
# 1. Đăng nhập admin, lấy access_token
curl -s -X POST http://localhost:3100/api/identity/admin/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"<email>","password":"<mật khẩu>"}'

# 2. Gọi API (thay <token>)
curl -s http://localhost:3100/api/competition/admin/events -H 'Authorization: Bearer <token>'

# 3. Tạo CLB
curl -s -X POST http://localhost:3100/api/competition/admin/clubs \
  -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' \
  -d '{"name":"CLB Demo","short_name":"DEMO","city":"Hà Nội"}'
```

## 10. Dữ liệu đang có trên DB chung

Ngày 10/12/2026 đã dọn dữ liệu thử: xoá mềm các giải 10–14 ("Thử nghiệm đợt 1 – sơ đồ", giải smoke "Thử Nghiệm Đợt 1 …",
hai giải "Thử phân công TT …", "Giải Cúp CLB Jujitsu 2026") cùng hồ sơ, nội dung, sàn, trận, ghế trọng tài của chúng;
xoá 3 đơn vị "Thử Nghiệm … CLB" và 13 VĐV của họ, 12 hồ sơ trọng tài cũ, loại hình thử và `FIGHTING_SHORT`, phiếu Mongo
của các giải đó. Tên người trên DB là tên bịa nhưng giống thật; dữ liệu mới không đặt chữ "thử". Role `COMP_VIEW_<số>`
(chỉ có `CLUBS_LIST`, `EVENTS_LIST`) cùng tài khoản admin `comp.viewer.<số>@gmail.com` (mật khẩu `12345678`) vẫn để thử
phân quyền: tài khoản này xem được CLB, giải nhưng thêm, sửa, xóa đều bị `403 PERMISSION_DENIED`.

Giải "Đại hội Thể thao toàn quốc lần thứ X năm 2026 - Môn Jujitsu" (id 9) có dữ liệu như đang vận hành: 15 đoàn (6 đoàn
cũ cùng Quân đội, Công an nhân dân, Huế, Quảng Ninh, Nghệ An, Khánh Hòa, Đồng Nai, Bắc Ninh, Thanh Hóa), khoảng 130 VĐV;
120 VĐV có hồ sơ đã duyệt, 6 VĐV còn chờ duyệt, 2 VĐV bị từ chối, mỗi nội dung cá nhân có 5–10 VĐV. Nạp bằng
`node scripts/competition-demo-data.mjs` (cần BE chạy ở máy dev, xem mục 1); script chỉ gọi API admin, chạy lại không
tạo trùng.

Giải 9 cũng có lịch 3 ngày đã công bố kèm kết quả mọi trận: 23 nội dung cá nhân có sơ đồ loại trực tiếp (bốc thăm tách
VĐV cùng đoàn, không tranh hạng 3; 3 nội dung Duo chưa có hồ sơ nên không có sơ đồ). Ngày 1 đánh tới hết tứ kết, ngày 2
bán kết, ngày 3 chung kết, 2 sàn mỗi buổi, 15 phút mỗi trận; nội dung có chung VĐV xếp cùng sàn để không chồng giờ. Nạp
bằng `node scripts/competition-demo-schedule.mjs` (chạy sau script trên, cũng chỉ gọi API admin, chạy lại không ghi
đè). Giải có 6 trọng tài (HNO, HCM, DNA, QDO, CAN, HUE).

Giải "Giải vô địch trẻ Jujitsu toàn quốc 2026" (id 15, công khai, ngày 12/12/2026, Nhà thi đấu Phú Thọ): loại hình
`FIGHTING_YOUTH` (2 hiệp × 3 phút), 10 nội dung loại trực tiếp lứa 15–17 tuổi (Nam 50, 55, 60, 66, 73 kg; Nữ 44, 48, 52,
57, 63 kg), 80 VĐV mới, mỗi nội dung 8 VĐV của 8 đoàn khác nhau, hồ sơ đã duyệt; 15 trọng tài, mỗi đoàn một người. Nạp
bằng `node scripts/competition-youth-event.mjs` (gọi API deployed, đổi bằng `API_URL`; chạy lại không tạo trùng; nạp luôn
6 trọng tài của giải 9). Sau đó `node scripts/competition-youth-schedule.mjs` bốc thăm, công bố sơ đồ 8 nội dung và lịch
2 ngày (ngày 1 tứ kết 32 trận, ngày 2 bán kết rồi chung kết 24 trận; 2 sàn, 10 phút một trận, chưa có kết quả). Nam 73kg
và Nữ 63kg để trống (chưa khóa, chưa bốc) để thử làm sơ đồ trên CMS; hai nội dung này có sức chứa 16 và thêm 5 đơn chờ
duyệt của VĐV mới (Nam 73kg: NAN, QNI, THO; Nữ 63kg: AGI, BNI) để thử duyệt, từ chối đơn.

## 11. Câu hỏi hay gặp

- **Màn báo "không tìm thấy dữ liệu" / 404 ở mọi route `/api/...`:** server `npm run dev` chưa khởi động lại sau khi
  đổi `.env.development.local`.
- **503 ở mọi route:** gateway không tới được identity hoặc service tắt; kiểm `IDENTITY_URL`, `JWKS_URL` trong
  `apps/gateway/.env` (máy dev: `http://localhost:3001`).
- **403 `PERMISSION_DENIED` với tài khoản admin không phải SUPER_ADMIN:** role chưa được gán quyền của route (mục 3), hoặc
  vừa gán xong mà chưa đăng nhập lại.
- **Danh sách giải/VĐV chỉ thấy 20 dòng:** BE phân trang, mặc định `limit=20`.
- **Giờ lệch 7 tiếng:** gửi `start_time` thiếu múi giờ; luôn gửi kèm `+07:00` (hoặc dùng `toISOString()`), và đổi giờ
  response từ UTC sang giờ địa phương khi hiển thị.

## 12. Hợp đồng với scoring (TCP S1, gói ngày, RabbitMQ E1)

Phần này cho người viết scoring (đợt 3) và người vận hành; FE không gọi các lệnh này. Tên lệnh, tên queue, khuôn dữ
liệu nằm ở `libs/messaging/src/lib/scoring-competition.contract.ts`; scoring import đúng file đó.

### 12.1 Biến môi trường của competition

| Biến           | Giá trị                                                               |
| -------------- | --------------------------------------------------------------------- |
| `TCP_HOST`     | Máy dev `127.0.0.1` (mặc định); trong container `0.0.0.0`             |
| `TCP_PORT`     | `4002` (mặc định)                                                     |
| `RABBITMQ_URL` | Bắt buộc. Máy dev đặt ở `BE-Jujitsu/.env` gốc (Nx tự nạp cho mọi app) |

RabbitMQ không tới được lúc khởi động thì competition dừng kèm lỗi (không treo chờ); trên VPS Docker tự bật lại.

Máy dev chạy competition local thì `RABBITMQ_URL` trỏ vhost `dev` (`amqp://…:5672/dev`), không dùng vhost mặc định:
competition production đang nghe queue ở đó, hai consumer sẽ chia đôi tin E1.

**Trên VPS:** `docker-compose.apps.yml` đặt sẵn `TCP_HOST: '0.0.0.0'` và `RABBITMQ_URL: ${COMPETITION_RABBITMQ_URL:?}`.
Trong Coolify phải có `COMPETITION_RABBITMQ_URL=amqp://<user>:<mật khẩu>@rabbitmq:5672` **trước khi deploy**; thiếu biến này
thì `docker compose` dừng cho cả 5 service, không riêng competition. Không publish cổng 4002 ra host: cổng này không có
xác thực.

### 12.2 Lệnh TCP (scoring writer → competition, cổng 4002)

| Lệnh                 | Payload               | Trả về                                                                 |
| -------------------- | --------------------- | ---------------------------------------------------------------------- |
| `match.start`        | `{ matchId, openId }` | `{ matchId, status, openId }`: trạng thái và mã đang lưu sau khi xử lý |
| `match.abort`        | `{ matchId, openId }` | `{ matchId, status, openId }`                                          |
| `day-package.get`    | `{ eventId, day }`    | Gói dữ liệu một ngày đã công bố (bên dưới)                             |
| `match.public-check` | `{ matchId }`         | `{ isPublic }`: khán giả có được xem điểm của trận không               |

`match.public-check` dùng cùng luật với lịch công khai: giải đang hiện, lịch đã công bố, trận đã có sàn. Trận không tồn tại
cũng trả `false`, không báo lỗi.

`openId` là mã lần bắt đầu trận do laptop sân tạo, dài 1–64 ký tự. `day` từ 1 tới 366.

Gói ngày:

```text
{ event_id, event_name, day, date, published_at,
  slots: [ { id, name, start_time, started,
             matches: [ { id, bout, category_name, round_label, status, round_count, round_seconds,
                          red: { name, club, known }, blue: { name, club, known } } ] } ] }
```

- Chỉ lấy lịch **đã công bố** (cột `slot_id`, `queue_position` của trận), không lấy bản nháp BTC đang xếp.
- Sàn theo thứ tự hiển thị; trận trong sàn theo hàng chờ. `start_time` dạng `HH:MM`. `started` là sàn đã có trận đang
  đấu hoặc đã đấu. `known: false` là góc chưa có người (ví dụ "Thắng trận #3").
- `round_count`, `round_seconds` lấy từ loại hình của hạng mục, máy chấm dùng để chạy đồng hồ.
- `published_at` là lần công bố gần nhất của **cả giải**, không phải mã phiên bản của riêng ngày đó; giải, sàn và trận
  được đọc bằng các câu truy vấn riêng.

Lỗi trả dạng `{ code, status }` (`status` theo HTTP):

| Mã                    | Khi nào                                                                  |
| --------------------- | ------------------------------------------------------------------------ |
| `VALIDATION_FAILED`   | Payload sai khuôn; kèm `fields` là tên các trường sai, không có `status` |
| `MATCH_NOT_FOUND`     | 404, trận không có                                                       |
| `MATCH_IS_BYE`        | 409, bắt đầu trận BYE                                                    |
| `MATCH_NOT_PUBLISHED` | 409, bắt đầu trận chờ đấu chưa nằm trong lịch đã công bố                 |
| `MATCH_NOT_READY`     | 409, bắt đầu trận chờ đấu còn thiếu người ở một góc                      |
| `EVENT_NOT_FOUND`     | 404, giải không có                                                       |
| `DAY_NOT_FOUND`       | 404, ngày không có sàn nào                                               |
| `DAY_NOT_PUBLISHED`   | 409, ngày có sàn nhưng chưa có trận nào đã công bố                       |
| `INTERNAL_ERROR`      | Lỗi lạ phía competition (đã ghi log)                                     |

### 12.3 Trận đi một chiều

| Lệnh                 | Trận chờ đấu          | Trận đang đấu                                                | Trận đã xong |
| -------------------- | --------------------- | ------------------------------------------------------------ | ------------ |
| `match.start` (mã X) | Thành đang đấu, lưu X | Cùng X: không đổi. Khác X: lưu X (laptop sân sập rồi mở lại) | Không đổi    |
| `match.abort` (mã X) | Không đổi             | Mã đang lưu = X: thành chờ đấu, xóa mã. Khác X: không đổi    | Không đổi    |

Gửi lại cùng lệnh bao nhiêu lần cũng ra cùng kết quả. Lệnh hủy mang mã cũ tới muộn không phá lần bắt đầu mới.

### 12.4 E1: tin "trận đã xong" qua RabbitMQ

- Queue `competition.match-finished` (quorum, tin thử lại tối đa 3 lần rồi vào `competition.match-finished.dlq`),
  competition xử lý từng tin một theo thứ tự gửi.
- Body: `{"pattern":"match.finished","data":{ matchId, openId, winCorner, resultType, finishRound, finishTime, description }}`,
  không có `id` (tin sự kiện), gửi với `persistent: true`. `winCorner` là `RED` hoặc `BLUE`; bốn trường kết quả còn lại
  bắt buộc có mặt, để trống thì gửi `null`.
- Luật ghi:
  - kết quả từ sân **luôn được ghi**, kể cả khi trận chưa nhận lệnh bắt đầu hoặc BTC đã nhập tay kết quả khác; người
    thắng sang trận kế như khi BTC nhập;
  - trận đã xong với **đúng** kết quả này (góc thắng, cách thắng, hiệp, thời điểm, mô tả; không so mã lần bắt đầu) thì
    bỏ qua, không ghi gì;
  - chỉ nhận trận đã nằm trong lịch công bố, không thì tin vào DLQ (`MATCH_NOT_PUBLISHED`).
- Xử lý tin: ghi DB xong mới ack. Lỗi nghiệp vụ (trận không có, chưa trong lịch, BYE, thiếu góc, trận kế đã đấu với
  người khác…) thì tin vào DLQ ngay. Lỗi hạ tầng (DB rớt) thì tin trả lại queue để thử lại. Tin sai khuôn vào DLQ, log
  ghi mã lỗi và tên trường sai.

### 12.5 Quy tắc vận hành

- BTC **không nhập tay kết quả** (`PUT /admin/matches/:id/result`) cho trận còn trong hàng chờ của sân, vì kết quả từ sân
  sẽ đè. Trận W.O xử tại bàn chấm.
- Chỉ một competition (nhánh có đợt 2) được chạy với RabbitMQ chung; lệnh `check` của script đòi `consumers=1`.
- DB chung đã có cột `matches.open_id`. Ai generate migration từ nhánh chưa có đợt 2 mà thấy `DROP COLUMN "open_id"`
  thì xóa dòng đó, đừng chạy.
- Tin E1 chỉ nói góc thắng (`winCorner`), gói ngày chỉ có tên từng góc. Vì vậy BE **chặn đổi góc đỏ ↔ xanh** của trận
  vòng tròn đã có trong lịch công bố (`PUT /admin/categories/:id/bracket/corners` trả 409 `BRACKET_SCHEDULED`). Muốn
  đổi thì gỡ trận khỏi lịch, đổi góc, công bố lại, rồi sân **tải lại gói ngày** trước khi chấm; gói cũ vẫn mang góc cũ.
- Tin trong DLQ không tự quay lại queue chính. Xem lý do ở log competition (`E1 trận <id>: …`). Chỉ gửi lại tin bị lỗi
  hạ tầng (DB rớt…) mà kết quả vẫn còn đúng, bằng cách để scoring gửi lại hoặc lệnh `publish` của script; tin E1 cũ có
  kết quả khác kết quả hiện tại sẽ ghi đè.

### 12.6 Thử nhanh

Bật `npx nx run-many -t serve -p identity gateway competition --watch=false`, rồi chạy trong `BE-Jujitsu/`:

```bash
node scripts/competition-messaging-smoke.mjs check              # cổng TCP, hai queue, đúng 1 consumer
node scripts/competition-messaging-smoke.mjs find <eventId> 1   # trận chờ đấu dùng được của giải đã công bố lịch, ngày 1
node scripts/competition-messaging-smoke.mjs package <eventId> 1 # gói ngày
node scripts/competition-messaging-smoke.mjs start <matchId> <openId>
node scripts/competition-messaging-smoke.mjs finish <matchId> <openId> RED
node scripts/competition-messaging-smoke.mjs demo <eventId> 1   # cả happy case; mỗi lần chốt kết quả thật một trận
```

Tin lỗi xem ở trang quản trị RabbitMQ `http://<IP Tailscale của VPS>:15672`, queue `competition.match-finished.dlq`.
