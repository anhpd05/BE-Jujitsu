# Hạ tầng Docker (MongoDB) và chuỗi kết nối khi deploy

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

## Checklist khi deploy

- [ ] `MONGO_URL` của từng service đổi sang dạng `@mongodb:27017/...&replicaSet=rs0`; bỏ `directConnection=true`
- [ ] Cổng `27017` bên trong container, không dùng `27019` (cổng `27019` chỉ là cổng publish ra máy dev)
- [ ] Đổi tên service `mongodb` thì sửa luôn `host` trong `rs.initiate` của healthcheck và mọi `MONGO_URL`
- [ ] Trên VPS không publish cổng Mongo ra Internet (bỏ `ports:` hoặc chỉ bind IP nội bộ)
- [ ] App dùng user riêng của service (`scoring_user`, ...), không dùng `root`; `authSource` là database chứa user đó

## Lỗi hay gặp

| Triệu chứng | Nguyên nhân |
|---|---|
| `getaddrinfo ENOTFOUND mongodb` khi chạy trên máy dev | Thiếu `directConnection=true` |
| `Transaction numbers are only allowed on a replica set member` | Mongo chưa chạy replica set (thiếu `--replSet` hoặc chưa `rs.initiate`) |
| `Authentication failed` | Sai `authSource`, hoặc volume khởi tạo bằng mật khẩu cũ (`MONGO_INITDB_*` và script init chỉ chạy khi volume trống) |
