# Thử nghiệm lỗi: tắt và làm treo service competition

Đo ngày 21/12/2026 trên một laptop (Docker Desktop 2 CPU, 2 GB RAM), hệ thống chạy bằng `docker compose up`.

## Luồng được thử

Lệnh **mở trận** của laptop sân: `POST /api/scoring/venue/matches/:id/open` → gateway → `scoring` → `competition` qua
TCP (S1). Đây là bước đầu của luồng nhiều bước mở trận (S1 rồi ghi Mongo, có hoàn tác).

Cơ chế chịu lỗi trên đường đi:

| Tầng                       | Cơ chế                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| gateway → scoring          | timeout 10 s; service tắt → 503 `SERVICE_UNAVAILABLE`, quá giờ → 504 `GATEWAY_TIMEOUT`                                          |
| scoring → competition (S1) | timeout 3 s → 504 `COMPETITION_TIMEOUT`; không nối được → 503 `COMPETITION_UNAVAILABLE`; lỗi nghiệp vụ giữ nguyên 4xx           |
| scoring → competition (S1) | **circuit breaker**: 5 lần liên tiếp 503/504 → mở mạch 10 s, trả ngay 503 `COMPETITION_CIRCUIT_OPEN`; hết 10 s cho một lượt thử |
| laptop sân                 | thử lại: gửi lại lệnh khi nhận 5xx (outbox), không gửi lại khi nhận 4xx; mọi lệnh idempotent theo `openId`                      |

"Trước" và "sau" chạy trên **cùng một bản code**: "trước" đặt `S1_CIRCUIT_BREAKER=false` (mạch không bao giờ mở, như
trước khi có breaker), "sau" là mặc định `true`.

## Cách chạy lại

```bash
docker compose up -d
S1_CIRCUIT_BREAKER=false docker compose up -d --force-recreate scoring   # "trước"; bỏ biến để về "sau"

node scripts/fault-test.mjs "Bình thường"
docker compose stop competition    && node scripts/fault-test.mjs "competition TẮT"  && docker compose start competition
docker compose pause competition   && node scripts/fault-test.mjs "competition TREO" && docker compose unpause competition
```

Mỗi lượt gửi 40 lệnh mở trận, 4 lệnh song song (4 thảm). DB mới không có trận nên khi competition khỏe, kết quả đúng là
404 `MATCH_NOT_FOUND` (lỗi nghiệp vụ trả về nhanh). Giữa hai kịch bản chờ hơn 10 s để mạch đóng lại.

## Kết quả

Độ trễ tính bằng ms, đo từ phía sân (qua gateway).

| Kịch bản                                         | Breaker | Mã trả về (số request)                                           |    p50 |  p95 |  max | Tổng 40 lệnh |
| ------------------------------------------------ | ------- | ---------------------------------------------------------------- | -----: | ---: | ---: | -----------: |
| Bình thường                                      | tắt     | 404 `MATCH_NOT_FOUND`: 40                                        |     56 |  484 |  516 |        1,2 s |
| Bình thường                                      | bật     | 404 `MATCH_NOT_FOUND`: 40                                        |     23 |   89 |  129 |        0,5 s |
| **1. competition TẮT** (`docker compose stop`)   | tắt     | 504 `COMPETITION_TIMEOUT`: 20, 503 `COMPETITION_UNAVAILABLE`: 20 |   3023 | 3092 | 3120 |   **19,8 s** |
| **1. competition TẮT**                           | bật     | 504: 4, 503 `UNAVAILABLE`: 4, 503 `COMPETITION_CIRCUIT_OPEN`: 32 | **20** | 3075 | 3111 |    **4,2 s** |
| **2. competition TREO** (`docker compose pause`) | tắt     | 504 `COMPETITION_TIMEOUT`: 40                                    |   3031 | 3107 | 3129 |   **30,5 s** |
| **2. competition TREO**                          | bật     | 504 `COMPETITION_TIMEOUT`: 8, 503 `COMPETITION_CIRCUIT_OPEN`: 32 | **16** | 3066 | 3096 |    **6,3 s** |
| Sau khi competition hồi phục                     | tắt     | 404 `MATCH_NOT_FOUND`: 40                                        |     50 |  175 |  263 |        1,0 s |
| Sau khi competition hồi phục                     | bật     | 404 `MATCH_NOT_FOUND`: 40                                        |     39 |   71 |   88 |        0,6 s |

Trong **mọi** lượt đo, `identity`, `commerce`, `scoring` đều trả `/health` 200: lỗi của competition không lan sang
service khác. Log của scoring có đúng một dòng "mở mạch" cho mỗi lần mạch mở.

## Nhận xét

- **Không treo, không lỗi chung chung.** Kể cả khi chưa có breaker, mọi request đều kết thúc trong ≈ 3,1 s (timeout S1
  3 s < timeout gateway 10 s) với mã phân biệt được: 504 khi competition chậm, 503 khi không nối được. Sân dựa vào đó để
  gửi lại; lỗi nghiệp vụ (404) thì không gửi lại.
- **Breaker cắt thời gian chờ khi lỗi kéo dài.** Khi competition treo, không có breaker thì lệnh nào cũng chờ đủ 3 s
  (p50 3031 ms, 40 lệnh mất 30,5 s). Có breaker, sau vài lệnh đầu thì mạch mở và các lệnh còn lại bị từ chối trong
  khoảng 16 ms (p50), cả lượt chỉ mất 6,3 s: **nhanh hơn khoảng 4,8 lần**, đồng thời scoring không còn giữ kết nối treo
  sang competition.
- **Vì sao có 8 lệnh timeout chứ không phải 5:** mỗi lượt gửi 4 lệnh cùng lúc; lệnh thứ 5–8 đã đi trước khi lệnh thứ 5
  kịp báo lỗi. p95 vẫn ≈ 3 s là do 8 lệnh đầu này.
- **Tự hồi phục.** Bật lại competition, chờ hết 10 s, lượt thử đầu tiên thành công thì mạch đóng; 40/40 lệnh trở lại
  404 nhanh như lúc bình thường, không phải khởi động lại service nào.
- **Đánh đổi:** trong 10 s mạch mở, lệnh bị từ chối ngay cả khi competition vừa sống lại. Sân gửi lại sau đó nên không
  mất lệnh, chỉ chậm tối đa 10 s.
