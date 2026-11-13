# ViJJ — Backend microservice

Nền tảng quản lý, chấm điểm giải đấu Jujitsu và hệ sinh thái người hâm mộ. Đồ án môn Phát triển phần mềm hướng dịch vụ.

![Kiến trúc tổng thể mục tiêu, 800.000 người dùng](Docs/images/kien-truc-tong-the.png)

*Sơ đồ container của kiến trúc mục tiêu (Hình 2, báo cáo giữa kì). Nét liền: gọi đồng bộ; nét đứt: sự kiện bất đồng
bộ; nét đậm: sao lưu.*

## Bài toán

ViJJ có hai phân hệ:

| Phân hệ | Người dùng | Làm gì |
|---|---|---|
| Quản lý và chấm điểm giải đấu (B2B) | Ban tổ chức (BTC), trọng tài, giám định, nhân viên | Quản lý giải, vận động viên, sơ đồ nhánh, lịch thi đấu; chấm điểm tại sân; chốt kết quả, xếp hạng |
| App người hâm mộ (B2C) | Người hâm mộ | Xem lịch, sơ đồ, **điểm trực tiếp**; mua vé (thanh toán SePay), mua hàng; đọc tin, xem video |

Ba yêu cầu khó nhất mà kiến trúc phải giải:

- **Chấm điểm không phụ thuộc Internet:** sân thi đấu có thể mất mạng. Tablet chấm điểm nối laptop sân qua LAN; laptop
  giữ "hàng nợ" và đồng bộ lên cloud khi có mạng (worker 8 s), nên không mất điểm.
- **Phát điểm trực tiếp cho hàng nghìn người xem** qua WebSocket, tách khỏi phần ghi điểm.
- **Mở bán vé đồng loạt** không bán quá số chỗ: giữ chỗ có thẩm quyền ở PostgreSQL, chặn sớm bằng Redis, nginx giới
  hạn tần suất; IPN SePay xử lý idempotent, có đối soát.

## Quy mô thiết kế

| Đại lượng | Giá trị |
|---|---|
| Tổng tài khoản | ~800.000 (theo cỡ app ViMMA) |
| Online lúc cao điểm | 16.000 |
| Xem điểm trực tiếp | 6.000 kết nối, thiết kế cho 12.000 |
| Đọc lịch, kết quả | ≈ 1.067 req/s tại nginx, ≈ 213 req/s tới service (cache 5 s) |
| Mở bán vé | ≈ 2.000 req/s tại nginx trong ~1 phút; tối đa 400 req/s vào `commerce` |
| Chấm điểm | 16 thao tác/s (4 thảm × 4 giám định) |

Phần lớn hệ số là giả định của nhóm, phải đo lại bằng load test. Số bản tính theo **N+1**, tổng 12 bản: gateway 2,
identity 2, competition 2, commerce 2, scoring live 3, scoring writer 1.

## Kiến trúc

**4 service nghiệp vụ**, chia theo bounded context, đứng sau nginx và API Gateway:

| Service | Cổng | Trách nhiệm | Kho dữ liệu riêng |
|---|---|---|---|
| `gateway` | 3000 | Điểm vào duy nhất của API: kiểm JWT và token thiết bị, rate limit, proxy HTTP/WS, timeout 10 s. **Không chứa nghiệp vụ** | Không |
| `identity` | 3001 | Tài khoản, vai trò, quyền, cấp JWT RS256 | PostgreSQL `identity_db` |
| `competition` | 3002 + TCP 4002 | Giải, VĐV, sơ đồ nhánh, lịch, kết quả chính thức, bài viết | PostgreSQL `competition_db`, MongoDB `competition_content_db` |
| `scoring` | writer 3005, live 3003, venue (laptop sân) | Một mã nguồn, ba vai trò: ghi điểm, phát điểm trực tiếp (Socket.IO), chấm tại sân khi mất mạng | MongoDB `scoring_db`, `redis-scoring`, `redis-venue` |
| `commerce` | 3004 | Vé, giữ chỗ, đơn hàng, saga thanh toán SePay, hoàn tiền | PostgreSQL `commerce_db`, `redis-commerce` |

**Giao tiếp giữa service** là danh sách đóng:

| Mã | Kiểu | Từ → đến | Việc |
|---|---|---|---|
| S1 | TCP, chờ trả lời (3 s) | scoring writer → competition | Mở trận / hủy lần mở trận |
| S2 | TCP, chờ trả lời (3 s) | commerce → competition | Hỏi trạng thái ngày thi đấu |
| E1 | RabbitMQ | scoring → competition | Trận đã chốt kết quả |
| E2 | RabbitMQ (outbox) | competition → commerce | Ngày thi đấu bị hủy hoặc đổi |
| V | HTTPS | laptop sân → gateway → scoring writer | Đồng bộ thao tác chấm |
| W1 | Webhook | SePay → gateway → commerce | Báo đơn đã thanh toán (IPN) |

Nguyên tắc: mỗi service một kho dữ liệu riêng, không truy vấn chéo; mọi lời gọi có timeout; chỉ retry ở một tầng;
luồng nhiều bước (mua vé, mở trận, hủy ngày thi đấu) có saga hoặc bước hoàn tác.

## Tech stack

| Thành phần | Công nghệ |
|---|---|
| Ngôn ngữ, framework | TypeScript, NestJS 11, Node 24 |
| Monorepo | Nx 24, npm workspaces |
| Cơ sở dữ liệu | PostgreSQL 17 (TypeORM), MongoDB 8 (Mongoose) |
| Cache, realtime | Redis 7.4 (node-redis), Socket.IO |
| Message broker | RabbitMQ 4.4 (amqplib) |
| Giao tiếp đồng bộ | NestJS TCP transport |
| Xác thực | JWT RS256, refresh token xoay vòng |
| Thanh toán | SePay (IPN, đối soát) |
| Cổng vào | nginx + certbot (HTTPS, cache, `limit_req`) |
| Triển khai | Docker Compose; Google Cloud (Singapore) |
| Client (repo khác) | Web quản trị Next.js, App người hâm mộ, tablet chấm điểm |

**Triển khai:** bản bảo vệ chạy trên 1 VPS `e2-standard-4`, mỗi service 1 bản; vận hành mục tiêu 2 VPS (ứng dụng
8 vCPU / 16 GB, dữ liệu 4 vCPU / 16 GB). Laptop mỗi sân chạy `scoring-venue` + `redis-venue`.

## Cấu trúc repo

```text
Be-Jujitsu/
├── apps/      service NestJS: identity, gateway (competition, scoring, commerce: chưa tạo)
├── libs/      mã dùng chung: constants, contracts, configuration, guards, decorators,
│              interceptors, middlewares, utils, messaging
├── rules/     quy tắc làm việc trong repo (chỉ mục ở AGENTS.md)
└── Docs/      ghi chép học Nx, hình
```

Trạng thái (14/11/2026): khung Nx đủ 2 app và 9 lib, cả 11 project lint, test, build, typecheck được; chưa có nghiệp vụ.

## Chạy

```bash
npm install
npx nx serve identity                      # build rồi chạy một service
npx nx run-many -t serve -p identity gateway
npx nx run-many -t lint test build typecheck
npx nx graph                               # đồ thị phụ thuộc giữa project
```

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| `../Docs/README.md` | Chỉ mục tài liệu dự án, nhật ký thay đổi |
| `../Docs/kien-truc/` | Yêu cầu, tổng quan, dữ liệu, giao tiếp, saga, xác thực, cấu trúc mã nguồn, Docker, quyết định |
| `../Docs/bao-cao-giua-ki/` | Báo cáo giữa kì, hình 1–15 |
| [AGENTS.md](AGENTS.md), [rules/](rules/) | Quy tắc khi tạo app/lib, import, commit |
| [Docs/bai-1.md](Docs/bai-1.md), [Docs/bai-2.md](Docs/bai-2.md) | Ghi chép học Nx trên repo này |
