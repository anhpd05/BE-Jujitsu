# API competition cho FE ghép

Tài liệu cho người làm `BaseWeb-Jujitsu` nối màn **CLB, VĐV, loại hình, giải đấu, hạng mục (nội dung)** vào BE thật thay
cho mock. Mọi ví dụ trong file này là **response thật** lấy từ BE đang chạy (24/11/2026). Swagger của BE để tra thêm:
`http://localhost:3100/api/docs` → chọn **competition** (bấm **Authorize**, dán access token).

Phạm vi BE hiện có: CLB, VĐV, loại hình, giải đấu, hạng mục, và 3 route công khai cho fan. **Chưa có**: ngày thi đấu,
thảm, lịch, đăng ký, cân, sơ đồ, kết quả, dashboard (xem mục 8).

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

   `competition/admin` nghĩa là mọi đường dẫn `/admin/...` của competition đi BE thật, còn lại (lịch, đăng ký, sơ đồ...)
   vẫn mock. **Chưa thêm `competition/public`**: BE mới có 3 route công khai (giải, hạng mục) mà FE còn gọi
   `/public/events/:id/schedule`, `/matches`, `/results`, `/public/categories/:id/bracket` chưa có ở BE; bật cả tiền tố
   `/public` là các route đó gọi BE và nhận 404. Khi nào FE tách được từng route thì bật.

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
| Tạo                 | Trả `201` kèm đối tượng vừa tạo (không còn chỉ trả id như mock)                                                                                                                                                         |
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
(`GET /api/identity/admin/permissions`, mục `app_service = "competition"`) tự thấy đủ 25 quyền dưới đây. Gán cho role:
`PUT /api/identity/admin/roles/:id/permissions` với `{ "permission_ids": [..] }`. Chọn quyền nào thì phải chọn kèm các
quyền ở cột "Cần kèm": thiếu thì identity trả `400 PERMISSION_DEPENDENCY_MISSING` (kèm danh sách quyền thiếu trong trường
`missing`) và role giữ nguyên.

| Code                 | Method | Path (sau `/api/competition`)            | Cần kèm                                                                   |
| -------------------- | ------ | ---------------------------------------- | ------------------------------------------------------------------------- |
| `CLUBS_LIST`         | GET    | `/admin/clubs`                           | —                                                                         |
| `CLUBS_CREATE`       | POST   | `/admin/clubs`                           | `CLUBS_LIST`                                                              |
| `CLUBS_UPDATE`       | PATCH  | `/admin/clubs/:id`                       | `CLUBS_LIST`                                                              |
| `CLUBS_DELETE`       | DELETE | `/admin/clubs/:id`                       | `CLUBS_LIST`                                                              |
| `ATHLETES_LIST`      | GET    | `/admin/athletes`                        | —                                                                         |
| `ATHLETES_DETAIL`    | GET    | `/admin/athletes/:id`                    | `ATHLETES_LIST`                                                           |
| `ATHLETES_CREATE`    | POST   | `/admin/athletes`                        | `ATHLETES_LIST`, `CLUBS_LIST`                                             |
| `ATHLETES_UPDATE`    | PATCH  | `/admin/athletes/:id`                    | `ATHLETES_LIST`, `ATHLETES_DETAIL`                                        |
| `ATHLETES_DELETE`    | DELETE | `/admin/athletes/:id`                    | `ATHLETES_LIST`                                                           |
| `DISCIPLINES_LIST`   | GET    | `/admin/disciplines`                     | —                                                                         |
| `DISCIPLINES_CREATE` | POST   | `/admin/disciplines`                     | `DISCIPLINES_LIST`                                                        |
| `DISCIPLINES_UPDATE` | PATCH  | `/admin/disciplines/:id`                 | `DISCIPLINES_LIST`                                                        |
| `DISCIPLINES_DELETE` | DELETE | `/admin/disciplines/:id`                 | `DISCIPLINES_LIST`                                                        |
| `EVENTS_LIST`        | GET    | `/admin/events`                          | —                                                                         |
| `EVENTS_DETAIL`      | GET    | `/admin/events/:id`                      | `EVENTS_LIST`                                                             |
| `EVENTS_CREATE`      | POST   | `/admin/events`                          | `EVENTS_LIST`                                                             |
| `EVENTS_UPDATE`      | PATCH  | `/admin/events/:id`                      | `EVENTS_LIST`, `EVENTS_DETAIL`                                            |
| `EVENTS_DELETE`      | DELETE | `/admin/events/:id`                      | `EVENTS_LIST`                                                             |
| `CATEGORIES_LIST`    | GET    | `/admin/events/:eventId/categories`      | `EVENTS_LIST`                                                             |
| `CATEGORIES_CREATE`  | POST   | `/admin/events/:eventId/categories/bulk` | `CATEGORIES_LIST`, `EVENTS_LIST`, `DISCIPLINES_LIST`                      |
| `CATEGORIES_DETAIL`  | GET    | `/admin/categories/:id`                  | `CATEGORIES_LIST`, `EVENTS_LIST`                                          |
| `CATEGORIES_UPDATE`  | PATCH  | `/admin/categories/:id`                  | `CATEGORIES_LIST`, `EVENTS_LIST`, `CATEGORIES_DETAIL`, `DISCIPLINES_LIST` |
| `CATEGORIES_DELETE`  | DELETE | `/admin/categories/:id`                  | `CATEGORIES_LIST`, `EVENTS_LIST`                                          |
| `CATEGORIES_LOCK`    | POST   | `/admin/categories/:id/lock`             | `CATEGORIES_LIST`, `EVENTS_LIST`                                          |
| `CATEGORIES_UNLOCK`  | POST   | `/admin/categories/:id/unlock`           | `CATEGORIES_LIST`, `EVENTS_LIST`                                          |

FE chỉ ẩn/hiện nút theo quyền là việc của FE; BE luôn kiểm lại ở mỗi request. Quyền của admin nằm trong access token
(`perms`), nên đổi quyền xong admin phải đăng nhập lại hoặc chờ làm mới token mới thấy.

## 4. Endpoint admin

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

**`DELETE /admin/athletes/:id`** → 204. `404 ATHLETE_NOT_FOUND`. (Sau này khi có đăng ký giải: `409 ATHLETE_IN_USE`, FE
đã có sẵn câu "chuyển sang Ngừng hoạt động".)

### 4.3 Loại hình thi đấu (`/admin/disciplines`)

Là "loại hình" (Ne-Waza, Fighting, Duo System) ở FE, dùng chung mọi giải.

**`GET /admin/disciplines`** → mảng, sắp theo `display_order` rồi id; `?is_active=true|false` để lọc.

```json
[
  {
    "id": 5,
    "code": "TAM_64910",
    "name": "Tạm lại 64910",
    "short_code": "",
    "description": "",
    "display_order": 0,
    "is_active": true,
    "used_by": 0,
    "created_at": "2026-11-24T07:58:33.017Z",
    "updated_at": "2026-11-24T07:58:33.017Z"
  }
]
```

`used_by` = số hạng mục chưa xóa đang dùng loại hình (ở mọi giải).

**`POST /admin/disciplines`** (201): `code` (1–50, **bắt buộc**, BE lưu chữ hoa), `name` (1–100, **bắt buộc**), `short_code`
(≤ 10, chữ hoa), `description`, `display_order` (0–9999, mặc định 0, nhỏ đứng trước), `is_active` (mặc định `true`).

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
    "id": 2,
    "event_id": 1,
    "name": "Ne-Waza Nam 45kg O18 64910",
    "code": "NWM45",
    "discipline_id": 1,
    "discipline_name": "Ne-Waza 64910",
    "weight_class": "45",
    "gender": "M",
    "age_min": 18,
    "age_max": null,
    "age_group": "O18",
    "type": "INDIVIDUAL",
    "bracket_type": "SINGLE_ELIMINATION",
    "max_participants": null,
    "is_locked": false,
    "created_at": "2026-11-24T07:58:27.016Z",
    "updated_at": "2026-11-24T07:58:27.016Z"
  }
]
```

- `weight_class`: chuỗi `"60"`, `"+94"`, `"62.5"`; `null` = không chia cân (vd. Duo). Số `kg` của mock = `parseFloat(weight_class)`.
- `gender`: `"M"`, `"F"`, `null` (hỗn hợp). `type`: `INDIVIDUAL` | `TEAM`. `bracket_type`: `SINGLE_ELIMINATION` | `ROUND_ROBIN`.
- `age_group`: `U14` (≤ 13), `U16` (14–15), `U18` (16–17), `O18` (≥ 18), `Mọi lứa` (không giới hạn), còn lại `12–15 tuổi`.

**`GET /admin/categories/:id`** → một hạng mục (cùng dạng). `404 CATEGORY_NOT_FOUND`.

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
`409 CATEGORY_LOCKED` (đổi `discipline_id` khi đã khóa), `400 AGE_RANGE_INVALID`, `400 DISCIPLINE_INACTIVE`.

**`POST /admin/categories/:id/lock`** và **`/unlock`** (200, trả hạng mục) — thay `setCategoryLocked`. Gọi lại với cùng
trạng thái không đổi gì. Khóa = ngừng nhận đăng ký (và cần trước khi bốc thăm, khi các tính năng đó có).

**`DELETE /admin/categories/:id`** → 204 (xóa mềm).

### 4.6 Thông báo của giải + thông báo đẩy (`/admin/events/:eventId/announcements`, `/admin/announcements/:id`)

| Route                                       | Quyền                  | Ghi chú                                                     |
| ------------------------------------------- | ---------------------- | ----------------------------------------------------------- |
| `GET /admin/events/:eventId/announcements`  | `ANNOUNCEMENTS_LIST`   | Mảng theo thứ tự hiển thị, cả tin đang ẩn                   |
| `POST /admin/events/:eventId/announcements` | `ANNOUNCEMENTS_CREATE` | Body có `send_push` để gửi thông báo đẩy ngay sau khi lưu   |
| `PATCH /admin/announcements/:id`            | `ANNOUNCEMENTS_UPDATE` | Sửa trường bất kỳ, gồm `is_visible`, `position` (tính từ 1) |
| `DELETE /admin/announcements/:id`           | `ANNOUNCEMENTS_DELETE` | 204, xóa mềm, đánh lại thứ tự                               |
| `POST /admin/announcements/:id/push`        | `ANNOUNCEMENTS_PUSH`   | Gửi đẩy cho tin chưa gửi được (`NONE` hoặc `FAILED`)        |

Thông báo lưu ở Mongo `competition_content_db` (collection `announcements`), nên **`id` là chuỗi ObjectId 24 ký tự hex**,
không phải số; `/:id` sai dạng → `400 INVALID_ID`.

Body tạo: `{ type?: "SCHEDULE"|"RESULT"|"GENERAL"|"RULE", title, body?, image_url?, is_visible?, position?, send_push? }`.
Response (admin):

```json
{
  "id": "6b102561011e72bdd560b60e",
  "event_id": 6,
  "type": "SCHEDULE",
  "title": "Lịch cân ngày 1",
  "body": "Cân từ 7h00\nMang CCCD",
  "image_url": null,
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
- Gửi đẩy chỉ khi tin đang hiện **và** giải `is_public` → `409 PUSH_REQUIRES_PUBLIC` (kiểm trước khi lưu).
- Gửi một lần: đã `SENT` thì `409 ANNOUNCEMENT_ALREADY_PUSHED`; sửa tin không tự gửi lại.
- Firebase lỗi thì tin vẫn được lưu, `push_status = FAILED`; BTC bấm gửi lại.

**Cho người làm app mobile** (Firebase Cloud Messaging, không cần đăng nhập):

1. App đăng ký topic `event_<id>` khi fan theo dõi một giải (`FirebaseMessaging.instance.subscribeToTopic("event_6")`),
   bỏ theo dõi thì `unsubscribeFromTopic`.
2. Thông báo đến có `notification.title/body` (hệ điều hành tự hiện) và `data`:
   `{ "type": "ANNOUNCEMENT", "event_id": "6", "announcement_id": "6b102561011e72bdd560b60e", "announcement_type": "SCHEDULE" }`.
3. Fan bấm vào thông báo → đọc `data.event_id` → gọi `GET /api/competition/public/events/:eventId/announcements`
   và mở tin có `id = data.announcement_id`.

## 5. Endpoint công khai (không cần token)

Chỉ thấy giải có `is_public = true`. Giải ẩn hoặc không có đều trả `404 EVENT_NOT_FOUND` (không lộ giải ẩn có tồn tại).

| Route                                       | Trả                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /public/events`                        | Mảng giải đang hiện, bắt đầu muộn nhất trước (không phân trang)                     |
| `GET /public/events/:id`                    | Một giải                                                                            |
| `GET /public/events/:eventId/categories`    | Mảng hạng mục của giải, đã sắp (cùng dạng mục 4.5)                                  |
| `GET /public/events/:eventId/announcements` | Tin đang hiện của giải, theo thứ tự hiển thị (không có `push_status`, `is_visible`) |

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
  "category_count": 3
}
```

Bản công khai không có `is_public`, `created_at`, `updated_at`.

## 6. Mã lỗi

FE đổi `message` (chữ hoa) sang câu tiếng Việt. Gợi ý nội dung:

| Mã                            | HTTP | Khi nào                                                       | Gợi ý câu hiện                                               |
| ----------------------------- | ---- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| `INVALID_ID`                  | 400  | Id trên đường dẫn không phải số nguyên dương                  | Mã không hợp lệ.                                             |
| `EMPTY_UPDATE`                | 400  | PATCH không có trường nào                                     | Chưa có thay đổi nào để lưu.                                 |
| `REGISTRATION_WINDOW_INVALID` | 400  | Mốc đóng đăng ký không sau mốc mở                             | Thời điểm đóng đăng ký phải sau thời điểm mở.                |
| `AGE_RANGE_INVALID`           | 400  | `age_min` lớn hơn `age_max`                                   | Tuổi tối thiểu không được lớn hơn tuổi tối đa.               |
| `DISCIPLINE_INACTIVE`         | 400  | Chọn loại hình đang tắt                                       | Loại hình này đang tắt, chọn loại hình khác.                 |
| `UNAUTHORIZED`                | 401  | Thiếu hoặc sai token                                          | (FE đã xử lý: refresh rồi gửi lại)                           |
| `FORBIDDEN`                   | 403  | Tài khoản fan vào route admin                                 | Bạn không có quyền vào khu này.                              |
| `PERMISSION_DENIED`           | 403  | Admin chưa được gán quyền của route                           | Tài khoản chưa được cấp quyền thao tác này.                  |
| `CLUB_NOT_FOUND`              | 404  | CLB không có hoặc đã xóa                                      | Không tìm thấy CLB.                                          |
| `ATHLETE_NOT_FOUND`           | 404  |                                                               | Không tìm thấy VĐV.                                          |
| `DISCIPLINE_NOT_FOUND`        | 404  |                                                               | Không tìm thấy loại hình.                                    |
| `EVENT_NOT_FOUND`             | 404  | Cũng khi giải ẩn ở route công khai                            | Không tìm thấy giải.                                         |
| `CATEGORY_NOT_FOUND`          | 404  |                                                               | Không tìm thấy nội dung.                                     |
| `CLUB_SHORT_NAME_EXISTS`      | 409  | Tên viết tắt trùng CLB khác                                   | Tên viết tắt đã có CLB khác dùng.                            |
| `CLUB_IN_USE`                 | 409  | Xóa CLB còn VĐV                                               | CLB còn hồ sơ VĐV nên không xóa được.                        |
| `DISCIPLINE_CODE_EXISTS`      | 409  | Mã loại hình trùng                                            | Mã loại hình đã tồn tại.                                     |
| `DISCIPLINE_IN_USE`           | 409  | Xóa loại hình còn hạng mục dùng                               | Loại hình còn nội dung đang dùng, hãy tắt thay vì xóa.       |
| `EVENT_NAME_EXISTS`           | 409  | Tên giải trùng giải chưa xóa                                  | Đã có giải trùng tên.                                        |
| `EVENT_HAS_CATEGORIES`        | 409  | Xóa giải còn hạng mục                                         | Giải còn nội dung thi đấu, xóa các nội dung trước.           |
| `CATEGORY_NAME_EXISTS`        | 409  | Tên hạng mục trùng trong giải (cũng là `reason` của `failed`) | Trùng tên nội dung đã có trong giải.                         |
| `CATEGORY_LOCKED`             | 409  | Đổi loại hình khi đã khóa danh sách                           | Nội dung đã khóa danh sách, mở khóa trước khi đổi loại hình. |
| `ANNOUNCEMENT_EMPTY`          | 400  | Thông báo không có chữ lẫn ảnh                                | Cần ít nhất nội dung chữ hoặc một ảnh.                       |
| `ANNOUNCEMENT_NOT_FOUND`      | 404  |                                                               | Không tìm thấy thông báo.                                    |
| `PUSH_REQUIRES_PUBLIC`        | 409  | Gửi đẩy khi tin đang ẩn hoặc giải đang ẩn                     | Chỉ gửi đẩy khi thông báo đang hiển thị và giải công khai.   |
| `ANNOUNCEMENT_ALREADY_PUSHED` | 409  | Gửi đẩy tin đã gửi thành công                                 | Thông báo này đã được gửi đẩy rồi.                           |

## 7. Đổi từ mock FE sang BE

Các file cần sửa nằm ở `src/api/competition/` (và route mock tương ứng khi còn dùng). BE không sửa gì của FE.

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

### Đổi tên trường

| FE (camelCase)                                                               | BE (snake_case)                                                                    | Ghi chú                                              |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `shortName`, `contactName`, `contactPhone`, `activeAthletes`                 | `short_name`, `contact_name`, `contact_phone`, `active_athletes`                   | CLB                                                  |
| `unitId`, `unitName`                                                         | `club_id`, `club_name`                                                             | VĐV                                                  |
| `fullName`, `cccdFront`, `cccdBack`, `avatar`, `isActive`                    | `full_name`, `cccd_front_url`, `cccd_back_url`, `avatar_url`, `is_active`          | VĐV                                                  |
| `startTime`, `locationName`, `locationAddress`, `posterUrl`                  | `start_time`, `location_name`, `location_address`, `poster_url`                    | Giải                                                 |
| `registrationOpenAt`, `registrationCloseAt`, `categoryCount`                 | `registration_open_at`, `registration_close_at`, `category_count`                  | Giải                                                 |
| `hiddenFromPublic`                                                           | `is_public` (**đảo**: `hiddenFromPublic = !is_public`)                             | Giải                                                 |
| `eventId`, `disciplineId`, `disciplineName`, `weightClass`                   | `event_id`, `discipline_id`, `discipline_name`, `weight_class`                     | Hạng mục                                             |
| `ageMin`, `ageMax`, `ageGroup`, `bracketType`, `maxParticipants`, `isLocked` | `age_min`, `age_max`, `age_group`, `bracket_type`, `max_participants`, `is_locked` | Hạng mục                                             |
| `shortCode`, `displayOrder`, `usedBy`                                        | `short_code`, `display_order`, `used_by`                                           | Loại hình                                            |
| `id` của giải, hạng mục kiểu `string`                                        | `number`                                                                           | Đổi kiểu `id`, `eventId`, `categoryId` sang `number` |

Cách đơn giản nhất: viết hàm đổi (`toClub`, `toAthleteDTO`, `toEventSummary`...) trong `src/api/competition/*.ts` để các
màn hiện tại vẫn nhận kiểu camelCase cũ, chỉ đổi lớp gọi API.

## 8. FE đang có mà BE chưa có

| Phần                                                                                                                | Trạng thái                                     | Cách xử lý tạm ở FE                                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `EventSummary.posterWord`                                                                                           | BE không lưu (chữ dọc trên poster)             | Hằng số hoặc suy từ tên giải                                                                    |
| `EventSummary.schedulePublishedAt`, `bracketCount`                                                                  | Chưa có (chờ lịch, sơ đồ)                      | `null` và `0`                                                                                   |
| `CategorySummary.kg`                                                                                                | Không có                                       | `weight_class ? parseFloat(weight_class) : null`                                                |
| `CategorySummary.bracket`, `progress`                                                                               | Chưa có (chờ sơ đồ)                            | `"none"`                                                                                        |
| `CategorySummary.total`, `approved`, `pending`                                                                      | Chưa có (chờ đăng ký)                          | `0`                                                                                             |
| Ảnh (CCCD, avatar, poster)                                                                                          | BE chỉ lưu chuỗi đường dẫn, **chưa có upload** | Ảnh chọn từ máy hiện chỉ là `blob:` URL tạm của trình duyệt, F5 là mất; đừng gửi `blob:` lên BE |
| `getDashboardSummary`, `listApproved`, `listBracketCategories`, `exportBrackets`                                    | Chưa có                                        | Giữ mock                                                                                        |
| Lịch, ngày thi đấu, thảm (`/events/:id/schedule`, `/days`), đăng ký, cân, sơ đồ, kết quả, route công khai tương ứng | Chưa có                                        | Giữ mock                                                                                        |
| Cảnh báo trùng họ tên + năm sinh khi thêm VĐV                                                                       | FE tự làm                                      | BE không kiểm                                                                                   |
| Chặn xóa VĐV đã đăng ký giải (`409`)                                                                                | Chờ feature đăng ký                            |                                                                                                 |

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

## 10. Dữ liệu test đang có trên DB chung

Để lại cho cả nhóm xem (tên bịa, không dọn): CLB và VĐV "Thử Nghiệm", loại hình `NE_WAZA_<số>` và `FIGHTING_<số>`, giải
"Giải Thử Nghiệm <số>" với 3 hạng mục. Role `COMP_VIEW_<số>` (chỉ có `CLUBS_LIST`, `EVENTS_LIST`) cùng tài khoản admin
`comp.viewer.<số>@gmail.com` (mật khẩu `12345678`) để thử phân quyền: tài khoản này xem được CLB, giải nhưng thêm, sửa,
xóa đều bị `403 PERMISSION_DENIED`.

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
