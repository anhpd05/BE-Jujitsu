# Soát và dọn `Docs/` theo báo cáo giữa kì v7 (12/11/2026)

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Chuẩn đối chiếu: `bao-cao-giua-ki/bao-cao-giua-ki-v7.docx`, `bao-cao-giua-ki/bao-cao-giua-ki-kien-truc-v2.docx` và Hình 1
(`bao-cao-giua-ki/images/hinh-01-kien-truc-demo.png`). Bộ thư viện và phiên bản chốt ngày 11/11 (D15, D33, cấu hình kho
trong `07`) mới hơn v7 nên được giữ; v7 không quy định thư viện nên không mâu thuẫn.

Cách làm: trích chữ hai file `.docx`, chia `kien-truc/` cho 4 agent đối chiếu và sửa tại chỗ, 1 agent phân loại các ghi chú
trong `bao-cao-giua-ki/`; các file còn lại soát trực tiếp. Bản sao toàn bộ `Docs/` trước khi dọn:
`plans/backups/docs-truoc-don-dep-20261112/Docs/`. File bị xóa nằm trong Thùng rác (Recycle Bin), khôi phục được.

## Đã sửa (lệch ít)

| File | Thay đổi | Căn cứ |
|---|---|---|
| `kien-truc/00` | Không sửa: đã khớp | v7 mục 1–5, Phụ lục A–C |
| `kien-truc/01` | "Fan App" → "App người hâm mộ" | Tên gọi trong v7 |
| `kien-truc/02` | Không sửa: đã khớp | v7 2.4, 2.5, Phụ lục B |
| `kien-truc/03` | Bảng biến môi trường thêm `*_URL` của gateway và `DATABASE_URL`, `MONGO_URL`, `REDIS_URL`; `SEPAY_IPN_SECRET` ghi IPN Auth Type = SECRET_KEY; câu về 503/504 với S1a, S1b không làm mất dữ liệu; chờ hủy chỉ tiếp tục hoàn tác | v7 3.3, 4.1 |
| `kien-truc/04` | Mở tạm cả khi laptop nhận lỗi rõ ràng (không chỉ mất mạng, quá 3 s); đặt chỗ lúc mở bán bị `limit_req` 400 req/s, dư trả 429 | v7 4.1, 4.2, Hình 8, Hình 11 |
| `kien-truc/05` | Quyền ví dụ `TICKET_REFUND` → `REFUND_CONFIRM: POST /refunds/:id/confirm`; ghi đường dẫn `POST /judges/pin-login` | v7 3.1 |
| `kien-truc/06` | Writer kiểm thiết bị gán **sân** (không phải thảm) và phiên đã qua PIN; bỏ câu cũ về `/webhooks/vnpay/**`; ghi rõ endpoint ghi của scoring do writer, `GET /matches/:id/snapshot` do live | v7 3.1 |
| `kien-truc/07` | Bảng bản bảo vệ thêm dòng Sao lưu; bảng ánh xạ thêm dòng Sân, Chi phí; SePay ghi script giả lập IPN chỉ ở chế độ dự phòng | v7 2.1, 6.1, Hình 1 (luồng B) |
| `kien-truc/08` | D16 và dòng đánh đổi hoàn tiền: thẻ quá hạn void cũng hoàn tay; 3 lần void lỗi → `REFUND_FAILED` → admin chuyển `REFUND_MANUAL`; D20 gán sân thay vì thảm; D30 bỏ phương án Kubernetes (GKE, FPT Cloud) | v7 3.1, 4.3, R7 |
| `kien-truc/du-lieu-rieng-tung-service.md` (chuyển từ `mang-may-tinh/cau-tru-db`) | Đổi tên, thêm đuôi `.md`, sửa link; bỏ Prisma (entity TypeORM trong từng app); thêm Mongo `competition_content_db`; `articles` sang Mongo, thêm `schedule_drafts`, outbox E2; Redis ghi đúng độ bền; bỏ emoji | v7 2.4, D15, D22 |
| `bao-cao-giua-ki/ban-nhanh-kien-truc-v2.md` | Sửa 4 đường dẫn hình hỏng (`h03`… → `hinh-NN`); S1 thêm `openId`, ngân sách 4 s; S2 hạn tổng 8 s; "tối đa 1 vCPU" → "dự toán ≈ 1 vCPU (GĐ)"; ngưỡng 70% theo từng máy; bảng kho dữ liệu theo v7 2.4; credit 90 ngày từ ngày đăng ký; bỏ dòng theo dõi trỏ tới file đã xóa | v7 2.2–2.5, 3.3, 5.5–5.7, R6, R13 |
| `thay-doi-quan-trong/quyet-dinh-thu-gon-business-...-2026-10-19.md` | Thêm ghi chú đầu file: bản ghi lịch sử, VNPay nay là SePay (D16) | v7 Phụ lục B |

## Đã xóa (lỗi thời nhiều hoặc không cần)

| File | Lý do |
|---|---|
| `be-data-spec.md`, `schema.sql` | Viết 19/10 cho "Jujitsu App v3" (có tab Nhiệm vụ, bảng tái dùng từ MMA, một schema chung); trái với kiến trúc 4 service, mỗi service một database |
| `visuals/vijj-core-structure.html`, `.page.yaml` | Dựng từ tài liệu 17/10 (VNPay, scoring một bản, đường hầm cho webhook), chưa từng dựng lại |
| `bao-cao-giua-ki/quyet-dinh-kien-truc-v2.md` | Bản nháp quyết định trước khi viết báo cáo; nội dung đã vào v7 và `08`; còn số sai (4 bản live, S1 thiếu `openId`, `redis-commerce` là nơi giữ chỗ) |
| `bao-cao-giua-ki/nhat-ky-quyet-dinh-20261108.md` | Nhật ký quá trình làm báo cáo; quyết định đã vào v7; đánh số hình cũ, trỏ tới bản docx v2/v3/v6 không còn |
| `bao-cao-giua-ki/checklist-hinh-kien-truc-v2.md` | Checklist vẽ lại một hình cũ (`h03`) đã xong; còn ghi mục tiêu 1 VPS, trái với v7 5.7 |
| `mang-may-tinh/docker-mapping-ccna.md` | Ghi chú học tập về mạng Docker, ví dụ lấy từ `mma-be` (MySQL 3308), không phải tài liệu của ViJJ |
| Thư mục rỗng `reports/`, `visuals/`, `mang-may-tinh/` | Không còn file |

Nội dung riêng mất theo `quyet-dinh-kien-truc-v2.md` (bằng chứng mã MMA, bảng ánh xạ Mongo MMA → ViJJ, ghi chú Windows Firewall)
vẫn còn trong bản sao lưu nếu cần.

## Giữ nguyên

- `Tich-Hop/` (Appwrite): phương án lưu ảnh/video, v7 chưa chốt nơi lưu; không mâu thuẫn.
- `ViJJ_Tong_Quan_Bai_Toan_Da_Chinh_Sua (1).docx`, `bai-tap-lon-yeu-cau-gui-sinh-vien_1.docx`: tài liệu nguồn (bài toán, đề bài).

## Quyết định của nhóm sau khi soát (12/11/2026)

| Quyết định | Đã sửa |
|---|---|
| Đăng nhập chỉ bằng email, không dùng số điện thoại | `05` bảng danh tính; `02` bỏ cột `users.phone` |
| **Hai cổng**, theo MMA (`config/policies.js`: `checkAdminSession` cho CMS, `checkSessionRef` cho cổng Trọng tài). Trọng tài chính đứng trên thảm bắt trận, **không dùng phần mềm**. **Trọng tài** ngồi bàn cạnh thảm dùng **cổng Trọng tài** (giao diện chấm điểm): mở trận, hết hiệp, duyệt hiệp, chốt kết quả, hủy trận, tạo và duyệt PIN giám định. Tài khoản Trọng tài (email + mật khẩu) do BTC tạo trên CMS, nằm trong `competition` (`referees`), không nằm trong `identity`. Như MMA chấm local: sáng ngày thi đấu tài khoản được **đồng bộ xuống laptop sân** trong gói ngày (chỉ mã băm), Trọng tài đăng nhập ở laptop qua **mạng nội bộ** nên mất Internet vẫn vào được | `05` (hai cổng, bảng danh tính, mục cổng Trọng tài, mục PIN giám định); `08` D12; `02` bỏ vai trò `HEAD_REFEREE` trong `identity`, `referees` thêm `email`, `password_hash`, `account_status`, gói ngày chứa tài khoản Trọng tài, `redis-venue` giữ phiên cổng Trọng tài, `referee_assignments.role` = `HEAD_REFEREE` (ghi nhận) / `REFEREE` / `JUDGE`; `03` S1a, E1, `requestedBy`, sơ đồ luồng 1a, 1c; `04` bỏ Saga 6, hủy trận trên cổng Trọng tài; `00` R6 còn 5 luồng; `01`, `06` (`venue/referee-auth/`), `07`, bản nhanh |
| Xóa `plans/261022-be-agents-md/plan.md` (plan cũ ngày 22/10, ghi Prisma, trỏ tới file đã xóa) | Đã đưa vào Thùng rác; bản sao ở `plans/backups/docs-truoc-don-dep-20261112/plans/` |

Đã đồng bộ hai file Word theo quyết định trên (12/11/2026, bản gốc ở `plans/backups/docx-truoc-dong-bo-trong-tai-20261112/`):

| File | Sửa |
|---|---|
| `bao-cao-giua-ki-v7.docx` | Mục 1.2 bảng người dùng (Trọng tài dùng cổng Trọng tài, trọng tài chính không dùng phần mềm); BR3, BR9 (Trọng tài mở trận, duyệt giám định); khối "Người dùng" của Hình 2–3; hai dòng Web quản trị (chỉ CMS cho BTC); đoạn gói ngày (thêm tài khoản Trọng tài) và **thêm một đoạn "Cổng Trọng tài"** ngay sau; dòng "identity sập"; bảng endpoint (`POST /users`, ba dòng kênh V do Trọng tài gọi); token thiết bị; câu duyệt hiệp ở mục độ bền; kịch bản Postman `POST /matches/:id/open`; Phụ lục B dòng laptop sân |
| `bao-cao-giua-ki-kien-truc-v2.docx` | Các chỗ tương ứng: bảng người dùng, khối "Người dùng", hai dòng Web quản trị, gói ngày + đoạn "Cổng Trọng tài", dòng "identity sập", dòng kênh V |

Chưa sửa được: chữ trong **hình** (PNG xuất từ Figma), ví dụ Hình 8 luồng 1a ghi "Tablet chấm điểm – trọng tài chính" và "PIN đã kiểm bằng gói ngày". Phải vẽ lại hình trên Figma rồi xuất PNG thay vào.

## Điểm mơ hồ còn lại (chuẩn không nói rõ)

- Một số chi tiết v7 không nhắc nhưng không trái: job hết hạn đơn mỗi phút, phiên PIN ở `redis-scoring`, video và banner ở PostgreSQL, Kubernetes trong mục "Không thuộc phạm vi".
