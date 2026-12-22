# Announcements

Thông báo của giải do BTC soạn; fan đọc ở app/trang công khai và nhận thông báo đẩy (Firebase Cloud Messaging).

## Dữ liệu sở hữu

- Mongo `competition_content_db`, collection `announcements` (nội dung của competition). Id là ObjectId (chuỗi 24 hex).
  `eventId` chỉ lưu số id của giải ở Postgres (khác DB, không có khóa ngoại); xóa mềm bằng `deletedAt`.
- `type` `SCHEDULE`/`RESULT`/`GENERAL`/`RULE`; `pushStatus` `NONE`/`SENT`/`FAILED`; `displayOrder` 0..n-1 trong giải.
- Không lưu token thiết bị: app tự đăng ký topic FCM `event_<eventId>`.

## API (prefix `/api/competition`)

| Method | Path                                                      | Ai gọi                                      |
| ------ | --------------------------------------------------------- | ------------------------------------------- |
| GET    | `/public/events/:eventId/announcements`                   | Công khai (tin đang hiện, giải `is_public`) |
| GET    | `/admin/events/:eventId/announcements`                    | `ANNOUNCEMENTS_LIST`                        |
| POST   | `/admin/events/:eventId/announcements` (`send_push`)      | `ANNOUNCEMENTS_CREATE`                      |
| PATCH  | `/admin/announcements/:id` (gồm `is_visible`, `position`) | `ANNOUNCEMENTS_UPDATE`                      |
| DELETE | `/admin/announcements/:id` (204)                          | `ANNOUNCEMENTS_DELETE`                      |
| POST   | `/admin/announcements/:id/push`                           | `ANNOUNCEMENTS_PUSH`                        |

## Phụ thuộc

- `EventsModule` (Repository<Event>, Postgres) để kiểm giải tồn tại. Lib: `@org/configuration/push.module`
  (`PushSender`), `@org/guards`.
- Env: `MONGO_URL`, `PUSH_ENABLED` (false = chỉ ghi log). Bật thì cần khóa service account:
  `FIREBASE_SERVICE_ACCOUNT_BASE64` (base64 của file JSON, VPS điền trong Coolify) hoặc `FIREBASE_SERVICE_ACCOUNT_PATH`
  (file, máy dev); có cả hai thì dùng base64.

## Luật nghiệp vụ chính

- `athlete_id`, `match_id` không bắt buộc: VĐV không có → 404 `ATHLETE_NOT_FOUND`, trận không có → 404 `MATCH_NOT_FOUND`, trận khác giải → 400 `MATCH_EVENT_MISMATCH` (`ContentLinksModule`). Có gắn thì payload đẩy có thêm hai trường này.
- Phải có nội dung chữ hoặc ảnh → 400 `ANNOUNCEMENT_EMPTY`.
- Gửi đẩy chỉ khi tin đang hiện và giải công khai → 409 `PUSH_REQUIRES_PUBLIC` (kiểm trước khi lưu).
- Gửi một lần: `SENT` thì không gửi lại (409 `ANNOUNCEMENT_ALREADY_PUSHED`); sửa tin không tự gửi lại. FCM lỗi thì
  vẫn lưu tin, ghi `FAILED`, BTC bấm gửi lại. Payload `data`: `type=ANNOUNCEMENT`, `event_id`, `announcement_id`.
