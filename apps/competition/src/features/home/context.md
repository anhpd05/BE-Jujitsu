# Home

Gom dữ liệu trang chủ app khán giả vào một request: giải sắp tới, tổng kết giải, VĐV nổi bật, video nổi bật, tin mới.

## Dữ liệu sở hữu

- Không có (chỉ đọc). Feed giữ trong process 60 giây, nhiều request cùng lúc chỉ tải một lần.

## API (prefix `/api/competition`, `@Public`)

| Method | Path           | Trả về                                                                                            |
| ------ | -------------- | ------------------------------------------------------------------------------------------------- |
| GET    | `/public/home` | `upcoming_event`, `recent_recap`, `athlete_spotlight`, `featured_videos[]`, `news[]` (max-age 60) |

## Phụ thuộc

- `EventsModule`, `RegistrationsModule` (Repository), `ResultsModule` (`getPublicResults`), `AthleteProfilesModule`
  (`getProfile`); model Mongo `Video`, `Announcement` đăng ký lại.

## Luật

- Chỉ dữ liệu giải `is_public`: video không gắn giải hoặc gắn giải công khai; tin của giải công khai.
- Giải sắp tới: `LIVE` mới nhất, không có thì `UPCOMING` có ngày bắt đầu từ bây giờ, gần nhất; không trả giải đã qua.
- Tổng kết: giải `ENDED` mới nhất, 3 CLB đầu bảng tổng sắp. VĐV nổi bật: HCV của hạng mục đầu tiên có HCV ở giải đó.
- VĐV nổi bật chỉ trả tên, CLB, ảnh, số HCV, số trận đã đấu, năm thi đầu (không CCCD, ngày sinh). Số HCV tính theo hồ
  sơ VĐV (sơ đồ đã công bố, chưa áp điều chỉnh BTC) nên có thể khác bục trao giải.
- Mỗi phần lỗi riêng: ghi log, trả `null`/`[]`, response vẫn 200 và lần đó không lưu cache. Ngoại lệ: chỉ riêng VĐV
  nổi bật lỗi thì bỏ VĐV, giữ tổng kết và vẫn lưu cache (thử lại sau 60 giây).
