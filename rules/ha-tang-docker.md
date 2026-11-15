# Hạ tầng Docker (MongoDB, PostgreSQL) và chuỗi kết nối khi deploy

## Vì sao có hai kiểu chuỗi kết nối Mongo

MongoDB chạy replica set một node `rs0` (để có oplog, dùng được transaction và change stream). Khi client kết nối kiểu
replica set, Mongo tự giới thiệu thành viên là `mongodb:27017` (tên service trong `docker-compose.infra.yml`, đặt ở
`rs.initiate` trong healthcheck). Client sẽ đi tìm theo tên đó. Tên `mongodb` chỉ phân giải được **trong mạng Docker**.

| App chạy ở đâu | Hiểu tên `mongodb`? | `MONGO_URL` dùng |
|---|---|---|
| Máy dev Windows (`nx serve`, Compass) | Không | `mongodb://<user>:<pass>@127.0.0.1:27019/<db>?authSource=<db>&directConnection=true` |
| Container cùng mạng Docker (local hoặc VPS) | Có | `mongodb://<user>:<pass>@mongodb:27017/<db>?authSource=<db>&replicaSet=rs0` |

Khi đưa app vào Docker hoặc lên VPS: **chỉ đổi giá trị `MONGO_URL` trong `.env`, không sửa code.** Code luôn đọc chuỗi
kết nối từ biến môi trường, không ghi cứng host, cổng hay tham số.

## PostgreSQL và pgAdmin

Postgres không có replica set nên chỉ khác host và cổng:

| App chạy ở đâu | `DATABASE_URL` dùng |
|---|---|
| Máy dev Windows (`nx serve`) | `postgresql://<service>_user:<pass>@127.0.0.1:5432/<service>_db` |
| Container cùng mạng Docker (local hoặc VPS) | `postgresql://<service>_user:<pass>@postgresdb:5432/<service>_db` |

pgAdmin (`http://localhost:5050`) chạy trong Docker: khi Register Server điền Host `postgresdb` (tên service), Port `5432`, không điền
`localhost`. pgAdmin chỉ dùng ở máy dev; trên VPS không chạy, hoặc chỉ bind `127.0.0.1` và vào qua SSH tunnel.

## Checklist khi deploy

- [ ] `MONGO_URL` của từng service đổi sang dạng `@mongodb:27017/...&replicaSet=rs0`; bỏ `directConnection=true`
- [ ] Cổng `27017` bên trong container, không dùng `27019` (cổng `27019` chỉ là cổng publish ra máy dev)
- [ ] Đổi tên service `mongodb` thì sửa luôn `host` trong `rs.initiate` của healthcheck và mọi `MONGO_URL`
- [ ] Trên VPS không publish cổng Mongo ra Internet (bỏ `ports:` hoặc chỉ bind IP nội bộ)
- [ ] App dùng user riêng của service (`scoring_user`, ...), không dùng `root`; `authSource` là database chứa user đó
- [ ] `DATABASE_URL` của từng service đổi host `127.0.0.1` thành `postgresdb`
- [ ] Không publish cổng Postgres và không mở pgAdmin ra Internet hoặc Tailscale
- [ ] VPS dùng bộ mật khẩu riêng, không chép `.env` của máy dev

## Lỗi hay gặp

| Triệu chứng | Nguyên nhân |
|---|---|
| `getaddrinfo ENOTFOUND mongodb` khi chạy trên máy dev | Thiếu `directConnection=true` |
| `Transaction numbers are only allowed on a replica set member` | Mongo chưa chạy replica set (thiếu `--replSet` hoặc chưa `rs.initiate`) |
| `Authentication failed` | Sai `authSource`, hoặc volume khởi tạo bằng mật khẩu cũ (`MONGO_INITDB_*` và script init chỉ chạy khi volume trống) |
| `$'\r': command not found` trong log init Postgres | File `.sh` bị đổi sang CRLF; `.gitattributes` ép `*.sh` dùng LF, chạy `git add --renormalize .` |
| Đổi mật khẩu trong `.env` nhưng đăng nhập Postgres/pgAdmin vẫn đòi mật khẩu cũ | Script init và `PGADMIN_DEFAULT_*` chỉ chạy khi volume trống; đổi bằng lệnh hoặc `down -v` (mất dữ liệu) |
