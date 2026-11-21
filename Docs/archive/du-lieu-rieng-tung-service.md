# Dữ liệu riêng của từng service

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Tài liệu này giải thích ViJJ hiểu và đáp ứng yêu cầu **"mỗi service có mã nguồn và dữ liệu riêng"**
(yêu cầu bắt buộc số 2 trong đề bài tập lớn) như thế nào. Danh sách bảng chi tiết xem
[02-du-lieu-tung-service.md](02-du-lieu-tung-service.md); cấu hình container xem
[07-trien-khai-docker.md](07-trien-khai-docker.md).

## 1. "Riêng" nghĩa là gì

"Riêng" **không** có nghĩa là mỗi service phải có một máy chủ DB riêng. "Riêng" nghĩa là:

1. **Service A không có đường nào đọc hoặc ghi thẳng vào dữ liệu của service B.**
2. Muốn dùng dữ liệu của service khác thì phải đi qua API của service sở hữu dữ liệu đó:
   lời gọi đồng bộ `S1a`, `S1b`, `S2` (TCP) hoặc event `E1`, `E2` (RabbitMQ), xem
   [03-giao-tiep-giua-service.md](03-giao-tiep-giua-service.md).

Ví dụ: `commerce` cần tên giải và ngày thi đấu để tạo loại vé thì gọi `S2 matchday.get` sang
`competition`. `commerce` **không** được chạy `SELECT ... FROM matchdays`.

## 2. Các mức tách dữ liệu

| Mức | Cách làm | Đạt "dữ liệu riêng"? | Ghi chú |
|---|---|---|---|
| 0. Dùng chung database | Mọi service đọc ghi chung bảng, chung user | Không | Anti-pattern *Shared Database*. Code mẫu einvoice làm kiểu này: một database `einvoice-app`, user `postgres`, thư mục `libs/entities` dùng chung |
| 1. Chung database, mỗi service một schema riêng | Một database, mỗi service một schema và một user chỉ có quyền trên schema của mình | Có (mức tối thiểu) | Không dùng |
| **2. Chung server, mỗi service một database và một user riêng** | Một server PostgreSQL (hoặc MongoDB) chứa nhiều database, mỗi database một user riêng, chặn quyền kết nối của `PUBLIC` | Có | **ViJJ dùng mức này cho PostgreSQL và MongoDB** |
| 3. Mỗi service một server DB | Mỗi service một container riêng | Có, rõ ràng nhất | ViJJ dùng mức này cho Redis (`redis-scoring`, `redis-commerce`) |

Dữ liệu được coi là riêng nhờ **quyền truy cập**, không phải nhờ số container hay số cổng.

## 3. Cấu trúc Postgres của ViJJ

Thứ tự lồng nhau trong Postgres: **server → database → schema → table**.

- **Server** (instance): một tiến trình Postgres, nghe **một cổng** (5432).
- **Database**: đơn vị tách biệt mạnh nhất bên trong server. Một kết nối chỉ vào được đúng một
  database. Không có câu `JOIN` nào nối bảng của hai database khác nhau.
- **Schema**: thư mục con trong database. ViJJ chỉ dùng schema mặc định `public`.
- **Table**: bảng dữ liệu.

```text
Postgres server (1 tiến trình, cổng 5432, chỉ nghe trong network internal)
├── identity_db        owner: identity_user
│   └── public: users, roles, user_roles, permissions, role_permissions, refresh_tokens
├── competition_db     owner: competition_user
│   └── public: clubs, coaches, athletes, referees,
│               events, matchdays, mats, categories,
│               registrations, weigh_ins,
│               matches, referee_assignments, result_conflicts,
│               schedule_drafts, outbox của E2, videos, banners
└── commerce_db        owner: commerce_user
    └── public: ticket_types, ticket_orders, tickets,
                products, shop_orders, shop_order_items,
                payments, refunds, processed_messages
```

Mỗi service chọn database bằng tên trong chuỗi kết nối, **cùng host và cùng cổng**:

```text
identity    → postgresql://identity_user:***@postgresdb:5432/identity_db
competition → postgresql://competition_user:***@postgresdb:5432/competition_db
commerce    → postgresql://commerce_user:***@postgresdb:5432/commerce_db
```

Muốn mỗi database một cổng (5432, 5433, 5434) thì phải chạy 3 server Postgres, tức là mức 3.

Khi vẽ sơ đồ và viết báo cáo: ghi **"1 Postgres server, 3 database"** và vẽ 3 hình trụ riêng trong
một khung "postgres container". Không ghi "1 database" và không vẽ một hình trụ chung bị 3 service
cùng trỏ vào, vì người đọc sẽ hiểu là dùng chung DB.

## 4. Hai lớp chặn truy cập chéo

| Lớp | Cách làm | Nếu service cố đọc DB khác |
|---|---|---|
| **1. Quyền trong Postgres** (bắt buộc) | Mỗi database có owner riêng; `REVOKE CONNECT ON DATABASE <db> FROM PUBLIC` | Postgres từ chối kết nối (`permission denied for database`), dù chung server và chung cổng |
| **2. Cấu hình service** | Mỗi service chỉ nhận `DATABASE_URL` và mật khẩu của chính nó qua biến môi trường; entity TypeORM nằm trong module dùng nó (`apps/<app>/src/modules/<module>/entities/`), migration nằm trong `apps/<app>/src/database/` của từng app; không có lib nào chứa entity hoặc schema dùng chung | Code không có thông tin đăng nhập của DB khác |

Chỉ có lớp 2 là chưa đủ: nếu các service dùng chung user `postgres`, chỉ cần đổi tên database trong
chuỗi kết nối là đọc được dữ liệu của service khác. Lớp 1 là bằng chứng kỹ thuật đưa vào báo cáo.

```mermaid
flowchart LR
  CM[commerce] -- commerce_user --> CDB[(commerce_db)]
  CP[competition] -- competition_user --> PDB[(competition_db)]
  CM -. "commerce_user → competition_db: permission denied" .-x PDB
  CM -- "S2 matchday.get (TCP)" --> CP
  subgraph PG[1 Postgres server · cổng 5432]
    CDB
    PDB
  end
```

User `postgres` (superuser) chỉ dùng cho script khởi tạo trong `docker/postgres/init/`, **không** cấp
cho service nào.

## 5. Mongo và Redis

| Kho | Cách tách | Chủ sở hữu |
|---|---|---|
| Mongo `scoring_db` | User `scoring_user` chỉ có vai trò `readWrite` trên `scoring_db` | `scoring` |
| Mongo `competition_content_db` (`articles`, `published_schedules`) | User `competition_content_user` chỉ có vai trò `readWrite` trên `competition_content_db` | `competition` |
| `redis-scoring` | Container riêng, AOF `appendfsync always` | `scoring` |
| `redis-commerce` | Container riêng, không lưu xuống đĩa | `commerce` |
| `redis-competition` | Container riêng, không lưu xuống đĩa; dự phòng, chưa có key | `competition` |
| Mongo `commerce_content_db` | User `commerce_content_user` chỉ có `readWrite` trên database này; dự phòng, chưa dùng | `commerce` |

MongoDB dùng một container với 2 database (mức 2, như PostgreSQL); user của `scoring` ghi sang
`competition_content_db` bị từ chối `Unauthorized` (đã chạy thử, xem [07](07-trien-khai-docker.md)).
Redis tách container (mức 3) vì Redis không có database và quyền theo user đủ chặt như Postgres; ACL
của Redis làm được nhưng khó cấu hình và khó giải thích hơn (quyết định D13 trong
[08-quyet-dinh-va-gioi-han.md](08-quyet-dinh-va-gioi-han.md)). Redis không đặt mật khẩu, nên tách container là quy ước:
container cùng mạng Docker vẫn gọi được Redis của service khác (đánh đổi ghi ở 08).

## 6. Đối chiếu với yêu cầu đề bài

| Yêu cầu trong đề | Phần liên quan đến DB | Đáp ứng |
|---|---|---|
| 2. Mỗi service có **mã nguồn và dữ liệu riêng**, giải thích vì sao chia | Mỗi service một database hoặc kho riêng, có user riêng, chặn kết nối chéo (mục 3–5); lý do chia service ở [01](01-tong-quan-kien-truc.md) | Đáp ứng |
| 5. Địa chỉ service lấy từ biến môi trường; mỗi service có `GET /health` | `DATABASE_URL`, `MONGO_URL`, `REDIS_URL` lấy từ env; `/health` kiểm tra kết nối tới kho của chính service | Đáp ứng |
| 6. Luồng nhiều bước qua ≥ 2 service, có hoàn tác | Vì không có transaction chung giữa các database, luồng nhiều bước dùng saga và bước bù trừ ([04](04-saga-va-hoan-tac.md)) | Đáp ứng |
| 7. Chạy cả hệ thống bằng `docker compose up` | Script trong `docker/postgres/init/` và `docker/mongo/init/` tự tạo database và user khi container khởi động lần đầu | Đáp ứng |
| 8. Thử ≥ 2 tình huống lỗi (tắt hoặc làm chậm một service) | Tắt container của một service không ảnh hưởng dữ liệu của service khác | Đáp ứng |
| Báo cáo: bảng service – dữ liệu – trách nhiệm | Bảng ở mục 5 và [02](02-du-lieu-tung-service.md) | Đáp ứng |

Đánh đổi đã chấp nhận: 3 service chung **một server Postgres** nên server này sập thì `identity`,
`competition` và `commerce` cùng mất DB. Đề bài yêu cầu demo **tắt một service**, không phải tắt DB,
nên mức 2 vẫn đủ. Nếu nhóm muốn thêm kịch bản "tắt DB của `commerce`, `competition` vẫn chạy" thì chuyển
sang mức 3: chỉ sửa `docker-compose.yml` và giá trị `DATABASE_URL`, code không đổi.

## 7. Lưu ý khi cài đặt

- **Không mở cổng 5432 ra Internet.** Service kết nối Postgres qua network `internal` của Docker. Nếu
  chạy trên VPS ngoài Docker thì Postgres chỉ nghe `127.0.0.1`.
- **Biến môi trường trong file `.sql` không được thay giá trị.** Script init của image Postgres chạy
  file `.sql` nguyên văn, nên chuỗi `${IDENTITY_DB_PASSWORD}` sẽ thành mật khẩu thật. Dùng file `.sh`
  gọi `psql` để đọc mật khẩu từ biến môi trường.
- **Migration không cần quyền `CREATEDB`.** Migration của TypeORM chạy bằng chính user chủ database
  (đã chạy thử với user `NOCREATEDB`); không cấp `CREATEDB` cho user của service.
- Có thể siết thêm bằng `pg_hba.conf`: mỗi user chỉ được đăng nhập vào đúng database của mình. Lớp
  `REVOKE CONNECT` ở mục 4 đã đủ cho đồ án.

## 8. Cách chứng minh khi bảo vệ

```bash
# Thành công: commerce_user vào database của chính nó
docker compose exec postgres psql -U commerce_user -d commerce_db -c "select 1"

# Phải thất bại với lỗi permission denied for database "competition_db"
docker compose exec postgres psql -U commerce_user -d competition_db -c "select 1"
```

Chụp kết quả hai lệnh trên đưa vào phần thiết kế kiến trúc của báo cáo.
