# Registrations

Hồ sơ đăng ký VĐV vào hạng mục của giải; BTC nhập thay CLB, duyệt, từ chối, loại, gỡ, hủy, sửa bản chụp.

## Dữ liệu sở hữu

- Bảng: `registrations` (xóa mềm; `event_id`, `category_id`, `athlete_id`, `parent_id` RESTRICT). Unique
  `(category_id, athlete_id)` giữa hồ sơ chưa xóa. `status` PENDING/CONFIRMED/DISQUALIFIED; `is_lead` null = cá nhân,
  true = trưởng đội, false = thành viên (`parent_id` → trưởng đội); `removal_type` REMOVED (gỡ) / CANCELLED (hủy).
- `snapshot` (jsonb): bản chụp đủ 7 trường hồ sơ VĐV, chụp lúc duyệt lần đầu; null = chưa duyệt, đọc hồ sơ gốc.

## API (prefix `/api/competition/admin`, chi tiết quyền ở `@org/contracts/permissions`, nhóm `REGISTRATIONS_*`)

| Method | Path                                                                         | Quyền                                     |
| ------ | ---------------------------------------------------------------------------- | ----------------------------------------- |
| GET    | `/events/:eventId/registrations`                                             | `REGISTRATIONS_LIST`                      |
| GET    | `/events/:eventId/clubs/:clubId/registrations`, `/athlete-entries`           | `_CLUB_LIST`, `_CLUB_ATHLETES`            |
| POST   | `/events/:eventId/registrations/individual`, `/team`, `/approve-all`         | `_CREATE`, `_CREATE_TEAM`, `_APPROVE_ALL` |
| POST   | `/registrations/:id/approve`, `/reject`, `/disqualify` (204)                 | `_APPROVE`, `_REJECT`, `_DISQUALIFY`      |
| DELETE | `/registrations/:id` (gỡ, body `reason?`), `/registrations/:id/cancel` (hủy) | `_DELETE`, `_CANCEL`                      |
| PATCH  | `/registrations/:id/snapshot` (204)                                          | `_UPDATE_SNAPSHOT`                        |

## Phụ thuộc

- `events`, `categories`, `athletes`, `matches` (import module, đọc bằng `manager` trong transaction). Lib: `@org/guards`.

## Luật nghiệp vụ chính

- Mọi thao tác ghi: transaction, khóa dòng giải trước. Thao tác theo id trên dòng thành viên → 400; áp cho cả đội.
- Tạo: giải chưa ENDED, đúng loại hạng mục, hạng mục chưa khóa, VĐV hoạt động, đúng giới tính, tuổi = năm bắt đầu giải
  (giờ VN) − năm sinh (`checkAthleteEligibility` cuối service); đội cùng CLB, thành viên không trùng.
- Duyệt (PENDING/DISQUALIFIED → CONFIRMED) chụp hồ sơ nếu chưa có bản chụp; từ chối PENDING → DISQUALIFIED; loại
  PENDING/CONFIRMED → DISQUALIFIED (được cả khi hạng mục khóa). Sửa bản chụp chỉ hồ sơ CONFIRMED, kiểm lại điều kiện.
- Gỡ: mọi trạng thái, chặn khi hồ sơ là góc của trận (409 `REGISTRATION_IN_BRACKET`); hủy: chỉ PENDING, không hiện lại.
