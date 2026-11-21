# Tài liệu kiến trúc ViJJ

Bộ tài liệu kiến trúc của backend, nằm trong git cùng code từ 21/11/2026 (trước đó ở `BTL-vijj/Docs/kien-truc/`, ngoài
repo).

> **Giai đoạn tham khảo, chưa phải chuẩn:** do AI soạn từ báo cáo giữa kì, nhóm dùng để tra cứu và ghi chú. Code thật và
> quyết định của nhóm khác tài liệu thì sửa tài liệu theo code.
> Chuẩn đối chiếu là báo cáo giữa kì v7, báo cáo kiến trúc v2 và Hình 1. Ba file này cùng các hình nằm ở
> `BTL-vijj/Docs/bao-cao-giua-ki/`, ngoài repo.

## Đọc theo thứ tự

| # | Tài liệu | Trả lời câu hỏi |
|---|---|---|
| 0 | [Yêu cầu đồ án và đối chiếu](00-yeu-cau-va-doi-chieu.md) | Thầy yêu cầu gì, thiết kế đáp ứng ở đâu |
| 1 | [Tổng quan kiến trúc](01-tong-quan-kien-truc.md) | Có những service nào, vì sao chia như vậy |
| 2 | [Dữ liệu từng service](02-du-lieu-tung-service.md) | Service nào sở hữu dữ liệu gì, lưu ở đâu |
| 3 | [Giao tiếp giữa service](03-giao-tiep-giua-service.md) | Ai gọi ai, khi nào, timeout bao nhiêu |
| 4 | [Saga và hoàn tác](04-saga-va-hoan-tac.md) | Luồng nhiều bước xử lý lỗi thế nào |
| 5 | [Xác thực và phân quyền](05-xac-thuc-phan-quyen.md) | Hai cổng (CMS, cổng Trọng tài), token, quyền, PIN giám định |
| 6 | [Cấu trúc mã nguồn](06-cau-truc-ma-nguon.md) | Thư mục Nx monorepo, khuôn module, các lib dùng chung, quy ước code |
| 7 | [Triển khai Docker](07-trien-khai-docker.md) | Container, cấu hình kho dữ liệu, image app, biến môi trường |
| 8 | [Quyết định và giới hạn](08-quyet-dinh-va-gioi-han.md) | Đã chọn gì, đánh đổi gì, chưa làm gì |
| + | [Dữ liệu riêng của từng service](du-lieu-rieng-tung-service.md) | Vì sao "mỗi service có dữ liệu riêng" dù dùng chung một server PostgreSQL và MongoDB; cách chứng minh khi bảo vệ |

## Quy ước sửa tài liệu

- Quyết định kiến trúc mới: cập nhật [08](08-quyet-dinh-va-gioi-han.md); đổi luồng giữa service: cập nhật
  [03](03-giao-tiep-giua-service.md). Danh sách lời gọi giữa service là **danh sách đóng**: thêm lời gọi mới phải sửa
  `03` trước khi code.
- Câu nào ghi "đã chạy thử" phải có lệnh và kết quả ghi lại trong một file ở `thay-doi/`.
- Mỗi lần sửa tài liệu trong thư mục này: thêm một file vào `thay-doi/` và một dòng vào bảng dưới.

## Nhật ký thay đổi

Các file cũ ghi `kien-truc/NN` hay `Docs/kien-truc/NN`: nay là file `NN` trong thư mục này.

| Ngày | Thay đổi | Ghi chép |
|---|---|---|
| 21/11/2026 | Chuyển `kien-truc/` và `thay-doi-quan-trong/` từ `BTL-vijj/Docs/` vào `BE-Jujitsu/Docs/Architecture/` để nằm trong git; sửa đường dẫn trong `AGENTS.md`, `rules/`, `Docs/bai-2.md` | File này |
| 21/11/2026 | Khuôn module theo feature, bỏ repository pattern: mỗi module giữ controller, service, DTO và entity của nhóm bảng nó sở hữu; service dùng thẳng `Repository` của TypeORM; `match_scores` thuộc `scoring/modules/matches`; gateway giữ nguyên; sửa `06`, `du-lieu-rieng-tung-service`, `rules/tao-lib.md` | [cau-truc-module-theo-feature-2026-11-21.md](thay-doi/cau-truc-module-theo-feature-2026-11-21.md) |
| 15/11/2026 | Dựng hạ tầng dev thật (`docker-compose.infra.yml`: MongoDB, PostgreSQL + pgAdmin, 3 Redis + RedisInsight, network `vijj-nw`); thêm `redis-competition` dự phòng; đổi tên service sang `mongodb`, `postgresdb`; chốt Redis không mật khẩu (D13 + đánh đổi ở `08`); sửa `07`, `01`, `02`, `08`, `du-lieu-rieng-tung-service` | [ha-tang-dev-docker-2026-11-15.md](thay-doi/ha-tang-dev-docker-2026-11-15.md) |
| 13/11/2026 | Chia lại `libs/` theo khung einvoice (thêm `constants`, tách `auth`, `common`); ghi chú tài liệu kiến trúc là giai đoạn tham khảo; tạo khung 9 lib trong `libs/` | [chia-lib-theo-einvoice-2026-11-13.md](thay-doi/chia-lib-theo-einvoice-2026-11-13.md) |
| 12/11/2026 | Soát toàn bộ `Docs/` theo v7, báo cáo kiến trúc v2 và Hình 1: sửa chỗ lệch trong `kien-truc/` và bản nhanh; xóa tài liệu lỗi thời | [don-dep-docs-theo-v7-2026-11-12.md](thay-doi/don-dep-docs-theo-v7-2026-11-12.md) |
| 11/11/2026 | Bỏ Prisma, chốt bộ phiên bản (D15, D33); sửa cấu hình PostgreSQL, MongoDB, Redis, RabbitMQ trong `07` sau review và chạy thử | [dong-bo-stack-va-cau-hinh-db-2026-11-11.md](thay-doi/dong-bo-stack-va-cau-hinh-db-2026-11-11.md) |
| 08/11/2026 | Cập nhật theo báo cáo giữa kì bản 2: SePay thay VNPay, laptop sân, scoring ba vai trò, MongoDB cho nội dung, nginx + certbot, 1 VPS | Phụ lục B của `bao-cao-giua-ki-v7.docx` |
| 19/10/2026 | Thu gọn business, đồng bộ UI theo phạm vi Jujitsu (bản ghi lịch sử; VNPay nay là SePay) | [quyet-dinh-thu-gon-business-va-dong-bo-ui-2026-10-19.md](thay-doi/quyet-dinh-thu-gon-business-va-dong-bo-ui-2026-10-19.md) |
