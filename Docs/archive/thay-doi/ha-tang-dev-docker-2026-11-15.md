# Dựng hạ tầng dev bằng Docker và đồng bộ tài liệu (15/11/2026)

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

**Giai đoạn tham khảo, chưa phải chuẩn.** Ghi lại các thay đổi khi dựng `BE-Jujitsu/docker-compose.infra.yml` thật
và sửa `kien-truc/` cho khớp code.

## Đã chạy thật trong `BE-Jujitsu/`

| Service | Image | Cổng máy dev | Ghi chú |
|---|---|---|---|
| `mongodb` | `mongo:8.0` | `127.0.0.1:27019` | Replica set `rs0` + keyFile; script init tạo `scoring_user`, `competition_content_user`, `commerce_content_user` (dự phòng) |
| `postgresdb` | `postgres:17-trixie` | `127.0.0.1:5432` | Script `.sh` tạo 3 database, 3 user, `REVOKE CONNECT ... FROM PUBLIC` |
| `pgadmin` | `dpage/pgadmin4:9.19` | `127.0.0.1:5050` | Chỉ dev |
| `redis-scoring` | `redis:7.4` | `127.0.0.1:16379` | AOF `always`, volume |
| `redis-commerce` | `redis:7.4` | `127.0.0.1:16380` | Không lưu đĩa |
| `redis-competition` | `redis:7.4` | `127.0.0.1:16381` | **Mới, dự phòng**, không lưu đĩa |
| `rabbitmq` | `rabbitmq:4.4-management` | `127.0.0.1:5672`, `127.0.0.1:15672` | **Thêm sau**, user từ `.env`, ngưỡng bộ nhớ 300 MiB, volume `rabbitmq_data` |
| `redis-insight` | `redis/redisinsight:3.8` | `127.0.0.1:5540` | Chỉ dev; 3 kết nối khai sẵn bằng `RI_REDIS_HOST1..3` |

Tất cả nằm trong network bridge `vijj-nw` (tên cố định). Đã kiểm: mọi container `healthy`; phân quyền Postgres chặn
user vào database khác; `redis-scoring` còn key sau `kill -9`, hai Redis kia mất key đúng thiết kế; container gọi nhau
bằng tên service.

## Quyết định

| Quyết định | Lý do | Đánh đổi |
|---|---|---|
| Thêm `redis-competition` dự phòng (thiết kế cũ ghi "Không có") | Nhóm muốn có sẵn kho khi `competition` cần (ví dụ cache), không phải sửa hạ tầng | Thêm khoảng 10 MB RAM khi rỗng (giới hạn 128 MB); cấu hình độ bền chọn tạm (không lưu đĩa), đổi khi có dữ liệu thật |
| Tên service `mongodb`, `postgresdb` (thay `mongo`, `postgres`) | Theo quy ước của nhóm | Host trong `MONGO_URL`, `DATABASE_URL` và `rs.initiate` đổi theo |
| Cổng dev Redis `1637x`, Mongo `27019` | Máy dev thường có Redis/Mongo cài sẵn chiếm cổng mặc định (máy đang dùng có service `Redis` của Windows ở `6379`) | Chỉ khác ở máy dev; trong Docker và trên VPS vẫn là cổng mặc định |
| Redis **không mật khẩu** | Theo thiết kế D13: đơn giản, ranh giới là không publish cổng | Container cùng mạng gọi được Redis của nhau (đã thử). Ghi vào bảng đánh đổi ở `08` |

## File đã sửa

| File | Thay đổi |
|---|---|
| `kien-truc/07` | Đầu file: hạ tầng dev đã chạy thật, tên service mới. Bảng container (tên, cổng dev, `redis-competition`, `commerce_content_db`), dự toán RAM (≈ 5,5 GB, ≈ 41%), mục Mongo (`mongodb:27017`, user dự phòng), mục Redis (ba container, chốt không mật khẩu), khung compose (`postgresdb`, `mongodb`, `redis-competition`), biến `REDIS_URL` của `competition`, healthcheck "ba Redis", mục mới "Hạ tầng dev", mạng và firewall |
| `kien-truc/08` | D13 (thêm `redis-competition`, không mật khẩu); dòng đánh đổi "Redis không có mật khẩu" |
| `kien-truc/01` | Sơ đồ thêm `redis-competition` nét đứt; bỏ câu "Không có `redis-competition`" |
| `kien-truc/02` | Bảng sở hữu dữ liệu, đoạn cấu hình kho (Redis và Mongo dự phòng); bỏ câu "Không có `redis-competition`" |
| `kien-truc/du-lieu-rieng-tung-service` | Host `postgresdb` trong chuỗi kết nối; bảng mục 5 thêm `redis-competition`, `commerce_content_db`; ghi chú Redis không mật khẩu |
| `README.md` | Danh sách kho dữ liệu; dòng nhật ký này |

Không sửa `bao-cao-giua-ki/` (báo cáo đã nộp) và handoff `plans/handoffs/vijj-db-stack-versions-docker-tests-20261111-1913.md` (bản ghi lịch sử).

Hướng dẫn chuỗi kết nối cho máy dev và Docker/VPS, checklist khi deploy: `BE-Jujitsu/rules/ha-tang-docker.md`.

## RabbitMQ (thêm sau, cùng ngày)

Đã thử bằng script tạm (`amqplib@2.3.1` + `amqp-connection-manager@5.0.1`, từ máy dev và từ container trong `vijj-nw`):
đăng nhập đúng/sai, `guest` bị từ chối; trang quản trị 200, sai mật khẩu 401; ngưỡng bộ nhớ 300 MiB; publisher confirm
50 tin persistent; ack thủ công, DLQ; 5 tin còn nguyên sau `docker restart`, `kill -9`, xóa và tạo lại container; client
tự kết nối lại khi broker restart, 100/100 tin đã confirm còn trong queue.

**Phát hiện:** trên 4.4, lỗi hạ tầng xử lý bằng `nack(msg, false, true)` bị giao lại 855 lần trong 3 giây, không vào
DLQ, vì từ 4.3 `nack` requeue không tính vào `x-delivery-limit`. Đổi sang `reject(msg, true)`: giao 4 lần rồi vào DLQ.
Đã ghi vào `kien-truc/03` (dòng "Hàng đợi lỗi") và `BE-Jujitsu/rules/ha-tang-docker.md`.

## Chưa làm

Dockerfile các app; mật khẩu hoặc ACL cho Redis (xem đánh đổi ở `08`); code RabbitMQ trong app (`libs/messaging`).
