# Khuôn module theo feature, bỏ repository pattern (21/11/2026)

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

**Giai đoạn tham khảo, chưa phải chuẩn.** Code thật khác tài liệu thì sửa tài liệu theo code.

## Lý do

Nhóm tham khảo cách chia `src/features/` của đồ án `backend-nestjs` (mỗi feature giữ controller, service, DTO, entity)
và muốn dùng cho từng service NestJS của ViJJ, nhưng bỏ lớp repository. Ở `backend-nestjs` mỗi bảng có thêm
`*.repository.ts`, `interfaces/*.repository.interface.ts` và kế thừa `BaseRepositoryAbstract`/`BaseServiceAbstract`.
ViJJ không cần lớp này: mỗi service gắn cố định một kho (R4), không có nhu cầu đổi DB, còn `Repository` của TypeORM đã
là lớp truy cập dữ liệu.

## Chốt

| Câu hỏi | Chốt |
|---|---|
| Tên thư mục | Giữ `modules/` |
| Entity | Trong module dùng nó: `modules/<module>/entities/` (MongoDB: `schemas/`); một module giữ bảng chính kèm bảng con |
| Repository | Bỏ; service dùng thẳng `@InjectRepository(Entity)` hoặc `@InjectModel` |
| Dùng dữ liệu của module khác | Gọi service mà module chủ export; ngoại lệ là quan hệ TypeORM phải import class entity |
| `match_scores` của scoring | Thuộc `modules/matches` (bỏ thư mục `schemas/` ở gốc `src/`) |
| Gateway | Giữ cấu trúc cũ (`auth/`, `proxy/`, `health/`, `config/`): không có module nghiệp vụ |

## File đã sửa

| File | Thay đổi |
|---|---|
| `06` | Viết lại mục "Cấu trúc một module nghiệp vụ" (ví dụ `shop-orders`, bốn quy tắc); cây `apps/identity` khớp code (thêm `config/`, `health/`, `typeorm.options.ts` đã ở `libs/configuration`); cây `apps/scoring` chuyển `match_scores` vào `matches`; chỗ đặt entity ở bảng "không chép"; quy ước tên file bỏ `.repository.ts`, thêm `.entity.ts`, `.schema.ts` |
| `du-lieu-rieng-tung-service.md` | Lớp 2: entity nằm trong module, migration vẫn ở `src/database/` |
| `rules/tao-lib.md` | Mục "Không làm": entity nằm trong `modules/<module>/entities/` |
| `README.md` (mục lục tài liệu kiến trúc) | Dòng nhật ký này |
