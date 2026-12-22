# Content links

Liên kết từ nội dung ở Mongo (video, thông báo) sang VĐV và trận ở Postgres. Không có API và bảng riêng; `videos` và `announcements` dùng `ContentLinksService`.

- VĐV không có → 404 `ATHLETE_NOT_FOUND`. Trận không có → 404 `MATCH_NOT_FOUND`. Trận khác giải của nội dung → 400 `MATCH_EVENT_MISMATCH`.
- `findMatchLabels`: nhãn `#12 · Fighting Nam 62kg`. Bốc thăm lại xóa mềm trận cũ, nội dung đang gắn trận đó vẫn giữ id nhưng không còn nhãn.
