# Tài liệu dự án ViJJ — Backend microservice

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Bản cũ của `BTL-vijj/Docs/README.md`, chép nguyên văn nên các link
> tương đối trong file có thể không còn mở được. Không dùng làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới
> của nhóm.

Nền tảng quản lý, chấm điểm giải đấu Jujitsu và hệ sinh thái người hâm mộ.
Backend viết bằng NestJS theo kiến trúc microservice, đáp ứng yêu cầu đồ án môn
Phát triển phần mềm hướng dịch vụ.

> Trạng thái (13/11/2026): **kiến trúc và bộ phiên bản đã chốt, đang dựng khung code.** Repo `BE-Jujitsu/` đã có
> app `identity` (cổng 3001), `gateway` (3000) và 9 lib (`constants`, `contracts`, `configuration`, `guards`,
> `decorators`, `interceptors`, `middlewares`, `utils`, `messaging`), scope `@org`; cả 11 project build được
> (`nx run-many -t build`). Lib mới là khung của generator, chưa có code thật. Tên project Nx đặt ngắn
> (`nx serve identity`). Ghi chép học Nx: `BE-Jujitsu/Docs/bai-1.md`, `bai-2.md`.
> Bản sẽ code là **bản bảo vệ chạy trên 1 VPS** (Hình 1).
> **Chuẩn của bộ tài liệu:** báo cáo giữa kì v7 (`bao-cao-giua-ki/bao-cao-giua-ki-v7.docx`), báo cáo kiến trúc v2
> (`bao-cao-giua-ki/bao-cao-giua-ki-kien-truc-v2.docx`) và Hình 1. Tài liệu nào lệch với ba nguồn này thì sửa theo chúng;
> riêng thư viện và phiên bản (D15, D33) chốt sau v7 và được giữ.
> **Tài liệu kiến trúc (nay ở [`BE-Jujitsu/Docs/Architecture/`](../BE-Jujitsu/Docs/Architecture/README.md), nằm trong git
> cùng code) và file README này đang ở giai đoạn tham khảo, chưa phải chuẩn:** do AI soạn từ báo cáo, nhóm dùng để tra
> cứu và ghi chú. Code thật và quyết định của nhóm khác tài liệu thì sửa tài liệu theo code.
> Những gì đã sửa gần đây: xem mục [Nhật ký thay đổi](#nhật-ký-thay-đổi).

## Kiến trúc tóm tắt

![Hình 1: bản bảo vệ chạy trên 1 VPS, mỗi service ×1](bao-cao-giua-ki/images/hinh-01-kien-truc-demo.png)

- **Một VPS Google Cloud** `e2-standard-4` (4 vCPU / 16 GB), IP tĩnh, `docker compose up -d`, mỗi service 1 bản.
- **Cổng vào:** nginx + certbot (80, 443): `app.` → Web quản trị, `api.` → API Gateway.
- **Service:** `gateway` (3000), `identity` (3001), `competition` (3002 + TCP 4002), `scoring` (một image, ba vai trò:
  writer 3005, live 3003, venue trên laptop sân), `commerce` (3004). Web quản trị Next.js (3100).
- **Kho dữ liệu, mỗi service một kho riêng:** PostgreSQL (`identity_db`, `competition_db`, `commerce_db`), MongoDB
  (`scoring_db`, `competition_content_db`; `commerce_content_db` dự phòng), `redis-scoring`, `redis-commerce`, `redis-competition` (dự phòng), RabbitMQ (E1, E2, DLQ).
- **Bên ngoài:** SePay (IPN thật vào `api.`), Cloud Storage (dump hằng ngày), laptop sân (`scoring-venue` + `redis-venue`)
  nối tablet qua LAN và lên `api.` qua HTTPS.
- **Hai cổng cho người vận hành** (theo MMA, chi tiết ở [05](../BE-Jujitsu/Docs/Architecture/05-xac-thuc-phan-quyen.md)):
  - **CMS** (Web quản trị, `app.`): Admin, BTC, nhân viên; đăng nhập email + mật khẩu qua `identity` (JWT).
  - **Cổng Trọng tài** (giao diện chấm điểm) chạy trên laptop sân, tablet nối qua LAN: Trọng tài ngồi bàn cạnh thảm,
    bấm theo hiệu lệnh của trọng tài chính (mở trận, duyệt hiệp, chốt kết quả, tạo và duyệt PIN giám định).
    Tài khoản Trọng tài do BTC tạo trên CMS, nằm ở `competition`, đồng bộ xuống laptop trong gói ngày nên mất Internet
    vẫn đăng nhập được. Trọng tài chính trên thảm không dùng phần mềm; giám định vào bằng PIN.
  - Đăng nhập chỉ bằng email, không dùng số điện thoại.
- **Lời gọi giữa service là danh sách đóng:** S1, S2 (TCP), E1, E2 (RabbitMQ), V (laptop sân → writer), W1 (IPN), P (SePay).

Bộ phiên bản (chi tiết và lý do ở [08](../BE-Jujitsu/Docs/Architecture/08-quyet-dinh-va-gioi-han.md) D15, D33):

| Thành phần | Server (image) | Thư viện trong code |
|---|---|---|
| PostgreSQL | `postgres:17-trixie` | `typeorm` 1.1.2 + `@nestjs/typeorm` 11.0.3 + `pg` 8.23.1 |
| MongoDB | `mongo:8.0` (replica set một node) | `mongoose` 9.12.1 + `@nestjs/mongoose` 11.0.4 |
| Redis | `redis:7.4` | `redis` (node-redis) 6.3.1 |
| RabbitMQ | `rabbitmq:4.4-management` | `amqplib` 2.3.1 + `amqp-connection-manager` 5.0.1 |
| Ứng dụng | `node:24-alpine` (tối thiểu 24.11) | NestJS 11 + `@nx/nest` 24.0, `@nestjs/config` 4.0.4 |

Phần "Môi trường vận hành mục tiêu (2 VPS)" trong [07](../BE-Jujitsu/Docs/Architecture/07-trien-khai-docker.md) còn giữ làm thiết kế mục tiêu,
nhóm không triển khai.

## Hướng làm

Thứ tự đã chốt (chi tiết lệnh ở mục "Exact next actions" của
[handoff](../plans/handoffs/vijj-db-stack-versions-docker-tests-20261111-1913.md)). Chỉ bắt đầu khi nhóm ra lệnh triển khai.

1. Khung workspace: đổi scope gói `@org` → `@vijj`, thêm `apps/*`, cài `@nx/nest` 24.0 và các thư viện ở bảng trên
   (cài ở `package.json` gốc).
2. Sinh 5 app NestJS, cổng theo [06](../BE-Jujitsu/Docs/Architecture/06-cau-truc-ma-nguon.md), mỗi app có `GET /health`; luật module boundaries.
3. App mẫu `identity`: các lib dùng chung (danh sách tham khảo theo khung einvoice ở mục `libs/` của
   [06](../BE-Jujitsu/Docs/Architecture/06-cau-truc-ma-nguon.md): `constants`, `contracts`, `configuration`, `guards`, `decorators`,
   `interceptors`, `middlewares`, `utils`, `messaging`), TypeORM + migration chạy bằng `node dist/migrate.js`,
   Dockerfile theo [07](../BE-Jujitsu/Docs/Architecture/07-trien-khai-docker.md).
4. `docker-compose.infra.yml` cho dev: lấy 5 khối kho dữ liệu trong `07` (đã chạy thử), cổng dev chỉ bind `127.0.0.1`.
5. Làm lần lượt `competition` (gồm tài khoản Trọng tài trên hồ sơ trọng tài), `scoring` (gồm cổng Trọng tài ở vai trò
   `venue`), `commerce`, `gateway` theo [02](../BE-Jujitsu/Docs/Architecture/02-du-lieu-tung-service.md), [03](../BE-Jujitsu/Docs/Architecture/03-giao-tiep-giua-service.md)
   và [05](../BE-Jujitsu/Docs/Architecture/05-xac-thuc-phan-quyen.md).
6. `docker-compose.yml` đầy đủ, triển khai lên VPS theo mục "Triển khai bản bảo vệ trên VPS" của `07`.

Việc còn mở trước khi code phần liên quan: bảng "Để sang giai đoạn chi tiết" trong [08](../BE-Jujitsu/Docs/Architecture/08-quyet-dinh-va-gioi-han.md),
cộng loại queue cho E1/E2, ACL Redis, sao lưu `mongodump --oplog`.

## Đọc theo thứ tự

Mục lục bộ tài liệu kiến trúc (10 file) ở [`BE-Jujitsu/Docs/Architecture/README.md`](../BE-Jujitsu/Docs/Architecture/README.md#đọc-theo-thứ-tự).

## Báo cáo giữa kì (chuẩn)

| Tài liệu | Nội dung |
|---|---|
| `bao-cao-giua-ki/bao-cao-giua-ki-v7.docx` | Báo cáo giữa kì đầy đủ (bản nộp mới nhất). Phụ lục B liệt kê thay đổi so với tài liệu kiến trúc cũ |
| `bao-cao-giua-ki/bao-cao-giua-ki-kien-truc-v2.docx` | Báo cáo chỉ phần kiến trúc |
| [Bản nhanh kiến trúc (bản 2)](bao-cao-giua-ki/ban-nhanh-kien-truc-v2.md) | Bản Markdown tóm tắt quy mô, số bản N+1, 2 VPS mục tiêu, các hình, tài liệu tham khảo |
| `bao-cao-giua-ki/images/` | Hình 1–15 (PNG xuất từ Figma). Hình 1 `hinh-01-kien-truc-demo.png` là bản bảo vệ 1 VPS |

## Nhật ký thay đổi

Nhật ký thay đổi tài liệu kiến trúc đã chuyển cùng bộ tài liệu:
[`BE-Jujitsu/Docs/Architecture/README.md`](../BE-Jujitsu/Docs/Architecture/README.md#nhật-ký-thay-đổi), file ghi chép ở
`BE-Jujitsu/Docs/Architecture/thay-doi/`.

## Tài liệu khác

| Tài liệu | Ghi chú |
|---|---|
| [Tích hợp Appwrite Storage](Tich-Hop/appwrite_storage_with_custom_backend_integration_guide.md), [handoff Appwrite](Tich-Hop/handoff-appwrite-media-storage-20261031-1508.md) | Phương án lưu ảnh/video, chưa chốt dùng (xem "Để sang giai đoạn chi tiết" ở `08`) |
| `ViJJ_Tong_Quan_Bai_Toan_Da_Chinh_Sua (1).docx` | Tổng quan bài toán nghiệp vụ (môn Phân tích nghiệp vụ); phần bài toán và người dùng đã đưa vào v7 mục 1 |
| `bai-tap-lon-yeu-cau-gui-sinh-vien_1.docx` | Đề bài tập lớn của giảng viên |

## Quy ước chung cho mọi tài liệu và mã nguồn

- Viết tiếng Việt có dấu; thuật ngữ kỹ thuật giữ nguyên tiếng Anh (gateway, saga, timeout…).
- Không dùng emoji trong tài liệu, mã nguồn, commit.
- Mỗi quyết định kiến trúc mới phải cập nhật [08-quyet-dinh-va-gioi-han.md](../BE-Jujitsu/Docs/Architecture/08-quyet-dinh-va-gioi-han.md)
  và, nếu đổi luồng giữa service, cập nhật [03-giao-tiep-giua-service.md](../BE-Jujitsu/Docs/Architecture/03-giao-tiep-giua-service.md).
- Danh sách lời gọi giữa service là **danh sách đóng**: thêm lời gọi mới phải sửa tài liệu số 3 trước khi code.
- Câu nào ghi "đã chạy thử" phải có lệnh và kết quả ghi lại (handoff hoặc file trong `BE-Jujitsu/Docs/Architecture/thay-doi/`).

## Nguồn tham khảo

| Nguồn | Dùng để |
|---|---|
| `Docs/ViJJ_Tong_Quan_Bai_Toan_Da_Chinh_Sua (1).docx` | Bài toán nghiệp vụ |
| `Docs/bai-tap-lon-yeu-cau-gui-sinh-vien_1.docx`; slide buổi 7 PTIT, mục 18 | Yêu cầu của đồ án |
| `D:/G5-Studio/VoLam_MMA/mma-be` | Tham khảo nghiệp vụ chấm điểm, vé, shop (chỉ đọc, không chép code) |
| `levannghia/einvoice-backend-tutorial` (bản cục bộ `einvoice-backend/`) | Khung Nx monorepo, TCP transport, saga, cách chia `libs/` |
| `Sairyss/domain-driven-hexagon` | Cách tổ chức phần nghiệp vụ phức tạp (chấm điểm, bốc thăm) |
