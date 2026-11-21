# Đồng bộ bộ phiên bản và sửa cấu hình kho dữ liệu (11/11/2026)

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Ghi lại những gì đã sửa trong `Docs/kien-truc/` ngày 11/11/2026, lý do và bằng chứng. Chi tiết lệnh chạy thử và kết quả ở
handoff `BTL-vijj/plans/handoffs/vijj-db-stack-versions-docker-tests-20261111-1913.md` (ngoài repo), mục "Verification".

Phạm vi triển khai chốt: **1 VPS** theo Hình 1 (`BTL-vijj/Docs/bao-cao-giua-ki/images/hinh-01-kien-truc-demo.png`, ngoài repo). Phần 2 VPS trong `07`
vẫn còn trong tài liệu như thiết kế mục tiêu nhưng nhóm không dùng. Repo `BE-Jujitsu/` chưa có thay đổi nào.

## Đợt 1 (khoảng 23:00): bỏ Prisma, chốt bộ phiên bản

| File | Trước | Sau |
|---|---|---|
| `08` D15 | Prisma cho PostgreSQL và MongoDB | TypeORM 1.x cho PostgreSQL, Mongoose 9 cho MongoDB, node-redis 6 cho Redis, `amqplib` 2 + `amqp-connection-manager` 5 cho RabbitMQ; `synchronize: false`, migration là bước deploy riêng |
| `08` D33 (mới) | Không có | Phiên bản nền: NestJS 11 + `@nx/nest` 24, Node 24, `postgres:17-trixie`, `mongo:8.0`, `redis:7.4`, `rabbitmq:4.4-management`, kèm hạn hỗ trợ |
| `08` bảng đánh đổi | Không có | Thêm 3 dòng: giới hạn 8 nhân của tài khoản dùng thử Google Cloud, ở lại NestJS 11, RabbitMQ phải nâng dòng định kỳ |
| `07` | Tag image cũ, không có khối `mongo` đầy đủ | Tag mới; khối `mongo` có replica set + keyFile + healthcheck; mục "Image của app và bước migration" |
| `06` | `prisma/schema.prisma` trong từng app | `src/database/` (TypeORM), `src/migrate.ts`, `schemas/` (Mongoose) |
| `02` dòng 4 | "schema Prisma" | "entity TypeORM và schema Mongoose" |

Bản trước đợt 1: `plans/backups/kien-truc-truoc-dong-bo-stack-20261111/`.

## Đợt 2 (khoảng 23:50): sửa cấu hình kho dữ liệu sau review

Review bởi agent kongming (2 vòng), sau đó từng điểm được chạy lại bằng Docker trước khi sửa.

| Vấn đề | Bằng chứng | Đã sửa ở |
|---|---|---|
| Script tạo user PostgreSQL dạng `.sql` không thay được biến mật khẩu | Mật khẩu thật bị từ chối, chuỗi `${IDENTITY_DB_PASSWORD}` đăng nhập được | `07`: đổi sang `docker/postgres/init/01-create-dbs.sh` dùng `psql -v`; `06` cây thư mục |
| Healthcheck MongoDB báo sẵn sàng quá sớm | Sau `rs.initiate()` trả `ok: 1`, còn khoảng 200 ms chưa ghi được | `07`: healthcheck chờ `db.hello().isWritablePrimary` |
| Lý do "`w:majority` cần replica set" sai | MongoDB 8.0 standalone vẫn nhận `w: "majority"` | `07`, `08` D33: lý do là oplog, transaction, change stream |
| RabbitMQ tính ngưỡng bộ nhớ theo RAM máy, không theo `mem_limit` 512 MB | Ngưỡng tính ra 8,7 GB | `07`, `06`: thêm `docker/rabbitmq/20-memory.conf` (300 MiB) |
| RabbitMQ không có user cho ứng dụng | `guest` từ container khác bị `403 ACCESS_REFUSED` | `07`: `RABBITMQ_DEFAULT_USER/PASS` |
| Redis không đặt `maxmemory` | Đầy 128 MB thì container bị kernel dừng (exit 137) | `07`: `maxmemory 64mb`, `noeviction` cho 2 Redis backend |
| `redis-commerce` vẫn lưu snapshot | Dừng bình thường rồi bật lại, bộ đếm giữ chỗ cũ quay về | `07`: `--appendonly no --save ""` |
| `redis-venue` chỉ fsync mỗi giây | Có thể mất khoảng 1 giây thao tác chấm điểm khi laptop mất điện | `07`: `appendfsync always` |
| Số kết nối PostgreSQL tính theo 2 VPS | Bản 1 VPS có 3 bản dùng PostgreSQL | `07`: 15 kết nối (1 VPS), 30 (mục tiêu) |
| Tag dòng phiên bản bị hiểu là cố định | Tag dòng vẫn nhận bản vá mỗi lần kéo | `08` D33: kéo image ở buổi diễn tập, ghi digest, giữ tới ngày bảo vệ |
| Lý do không dùng `nx prune`, dòng đánh đổi RabbitMQ | Ghi chưa đúng nguồn | `07`, `08` |

Kiểm tra sau khi sửa: năm khối kho dữ liệu của `07` lấy nguyên văn, chạy cùng lúc, cả 5 lên `healthy` sau 20 giây.

Giữ nguyên dù review nghi ngờ: giới hạn 8 nhân của tài khoản dùng thử (điều khoản Google Cloud mục 3.1 ghi rõ).

Bản trước đợt 2: `plans/backups/kien-truc-truoc-review-db-20261111/`.

## Chưa làm

- ACL và mật khẩu cho Redis; sao lưu `mongodump --oplog` và khôi phục; ngưỡng bộ nhớ dưới tải thật.
- Chọn loại queue cho E1/E2 trong `03` (lần thử dùng quorum queue, giới hạn gửi lại 3 lần).
- `plans/261022-be-agents-md/plan.md` còn ghi Prisma ở 3 dòng.
- Trang trực quan `visuals/vijj-core-structure.html` chưa dựng lại (12/11/2026: đã xóa vì lỗi thời, xem `don-dep-docs-theo-v7-2026-11-12.md`).
