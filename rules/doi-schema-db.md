# Đổi schema DB: entity là chuẩn, TypeORM sinh migration

Áp dụng khi thêm bảng, thêm/bỏ/sửa cột, index, quan hệ của service dùng PostgreSQL (hiện có `identity`).

## Nguyên tắc

- **Code trước, DB sau.** Entity (`@Entity`, `@Column`, `@Index`, `@ManyToMany`…) là chuẩn của schema. Muốn đổi DB thì
  sửa entity, để TypeORM sinh file migration, rồi chạy migration.
- **Không vào DB sửa tay** (pgAdmin, psql), **không viết SQL migration tay**. Sửa tay làm DB lệch code: lần generate sau
  TypeORM thấy lệch và sinh lệnh xóa đúng phần vừa sửa. Ngoại lệ duy nhất: thứ decorator không tả được (unique index
  trên `lower("email")` trong migration init).
- **Không bật `synchronize: true`**: DB dùng chung, app của người đang chạy entity cũ có thể xóa cột người khác vừa thêm.
- Entity không dùng `@Check`. Cột chỉ nhận vài giá trị cố định của bảng mới viết `@Column({ type: 'enum', enum: [...] })`.
  Xem [kien-truc-code.md](kien-truc-code.md) luật 10.
- Entity kế thừa `TimestampedEntity` (`created_at`, `updated_at`, `deleted_at`), không khai lại 3 cột này; xóa bằng
  `softDelete()`. Xem [kien-truc-code.md](kien-truc-code.md) luật 12.

## Các bước

Ví dụ thêm bảng `tickets` vào `identity`. Sửa bảng cũ làm y hệt, bỏ qua bước 2, 3.

1. **Pull code, chạy migration mới nhất** trước khi đụng entity:

   ```bash
   git pull
   npx nx run identity:migrate      # DB chung có đủ migration của người khác
   ```

   Generate so entity với DB chung: DB còn thiếu migration của người khác thì file của mình lẫn cả lệnh của họ.

2. **Viết entity** `src/features/tickets/entities/ticket.entity.ts`:

   ```ts
   import { TimestampedEntity } from '@org/configuration/timestamped.entity';

   @Entity('tickets')
   export class Ticket extends TimestampedEntity {
     @PrimaryColumn({ length: 35 })
     id!: string;

     @Column({ length: 100 })
     title!: string;

     @Column({ type: 'enum', enum: ['OPEN', 'CLOSED'], default: 'OPEN' })
     status!: 'OPEN' | 'CLOSED';
   }
   ```

3. **Đăng ký entity ở 2 chỗ:**
   - Module của feature: `imports: [TypeOrmModule.forFeature([Ticket])]` (thêm `exports: [TypeOrmModule]` nếu module
     khác cần dùng). Service dùng `@InjectRepository(Ticket) private readonly tickets: Repository<Ticket>`.
   - `IDENTITY_ENTITIES` trong `src/core/database/data-source.ts`. Thiếu chỗ này thì generate không thấy bảng.

4. **Sinh migration** (tên viết PascalCase, nói đúng việc):

   ```bash
   npx nx run identity:migration-generate --name=AddTickets
   ```

   Ra file `src/core/database/<timestamp>-AddTickets.ts` đã format. Không sửa nội dung file này.

5. **Đọc lại file vừa sinh:** chỉ có lệnh đúng thay đổi của mình. Gặp `DROP` lạ thì dừng, xem mục "Khi file sinh ra
   lạ".

6. **Thêm class migration vào cuối `IDENTITY_MIGRATIONS`** trong `data-source.ts`.

7. **Kiểm tra** (bắt buộc `--skip-nx-cache`, có cache thì Nx trả kết quả cũ, không chạm DB):

   ```bash
   npx nx test identity --skip-nx-cache
   ```

   `core/database/migrations.spec.ts` chạy migration lên database `identity_test` (cùng server VPS, không phải DB chung)
   rồi kiểm entity khớp DB. Quên bước 4 hoặc 6 thì test đỏ và in câu SQL còn thiếu.

8. **Commit entity + file migration + `data-source.ts` cùng một commit**, báo nhóm, rồi chạy lên DB chung:

   ```bash
   npx nx run identity:migrate
   ```

## Khi file sinh ra lạ

| Thấy trong file                                   | Nguyên nhân                                                                                    | Làm gì                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Lệnh của bảng mình không đụng tới                 | DB chung còn thiếu migration của người khác                                                    | Xóa file vừa sinh, chạy `identity:migrate`, generate lại                                 |
| `DROP COLUMN` + `ADD COLUMN` cùng một cột         | Đổi kiểu cột (`varchar` → `enum`, đổi `length`…): TypeORM xóa rồi tạo lại cột, **mất dữ liệu** | Bảng có dữ liệu thì không đổi kiểu cột; giữ kiểu cũ, chặn giá trị ở code bằng kiểu union |
| `DROP INDEX`/`DROP CONSTRAINT` tên `uq_…`, `fk_…` | Entity thiếu tên ràng buộc đang có trên DB                                                     | Ghi tên trong decorator (`@Index('uq_…')`, `foreignKeyConstraintName`) rồi generate lại  |
| `No changes in database schema were found`        | Entity chưa đổi hoặc chưa có trong `IDENTITY_ENTITIES`                                         | Kiểm bước 3                                                                              |

## Không làm

- Không sửa, xóa hay đổi tên file migration **đã chạy trên DB chung**: TypeORM nhớ tên migration đã chạy trong bảng
  `migrations`. Sai thì sinh migration mới để sửa.
- Không xóa file migration chưa chạy để "cho gọn": DB mới (máy mới, `identity_test`) dựng lại schema bằng cách chạy lần
  lượt mọi file từ init.
- Gộp nhiều migration thành một chỉ khi **chưa** DB dùng chung nào chạy chúng.
