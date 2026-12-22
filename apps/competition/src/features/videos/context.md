# Videos

Video YouTube do BTC đăng, phát bằng player YouTube nhúng (BE chỉ lưu link).

## Dữ liệu sở hữu

- Collection Mongo `videos` (competition_content_db, xóa mềm bằng `deletedAt`). Giải, VĐV nằm ở Postgres nên chỉ lưu `eventId`, `athleteId`; `matchId` là chuỗi, chưa kiểm vì BE chưa có module trận.

## API (prefix `/api/competition`)

| Method | Path                                                                                | Quyền             |
| ------ | ----------------------------------------------------------------------------------- | ----------------- |
| GET    | `/admin/videos` (mảng, theo `display_order`)                                        | `VIDEOS_LIST`     |
| GET    | `/admin/videos/metadata?url=` (tên, kênh)                                           | `VIDEOS_METADATA` |
| POST   | `/admin/videos`                                                                     | `VIDEOS_CREATE`   |
| PATCH  | `/admin/videos/:id` (id là ObjectId)                                                | `VIDEOS_UPDATE`   |
| DELETE | `/admin/videos/:id` (204)                                                           | `VIDEOS_DELETE`   |
| GET    | `/public/videos` (phân trang; lọc `event_id`, `athlete_id`, `category`, `featured`) | public            |
| POST   | `/public/videos/:id/view` (204)                                                     | public            |

## Phụ thuộc

- `EventsModule`, `AthletesModule` (kiểm giải, VĐV được gắn tồn tại). YouTube oEmbed (`YoutubeMetadataService`).

## Luật nghiệp vụ chính

- `url` phải là link YouTube (`youtube.com/watch?v=` hoặc `youtu.be/`), `title` 1–255 ký tự. `is_active` mặc định true, `is_featured` false, `display_order` 0.
- `event_id`, `athlete_id` không có → 404 `EVENT_NOT_FOUND` / `ATHLETE_NOT_FOUND`; null là không gắn.
- `metadata`: oEmbed không trả thời lượng và lượt xem nên chỉ trả `title`, `channel`, `thumbnail_url`. Video không có hoặc bị khóa nhúng → 404 `YOUTUBE_VIDEO_NOT_FOUND`; YouTube không trả lời → 502 `YOUTUBE_UNAVAILABLE`.
- Public chỉ thấy video `is_active`, chưa xóa, không gắn giải hoặc gắn giải công khai (cùng luật với `GET /public/home`). Sắp: nổi bật trước, rồi `display_order`, rồi mới đăng trước. `youtube_id`, `thumbnail_url` tách từ link YouTube.
- `view_count` cộng 1 mỗi lần gọi `POST /public/videos/:id/view`, CMS chỉ đọc. Không chống bấm lặp (competition chưa có Redis) nên số này chỉ để tham khảo. Cộng lượt xem không đổi `updated_at`.
