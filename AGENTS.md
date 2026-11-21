# BE-Jujitsu — quy tắc cho agent

## Bối cảnh nhóm

Nhóm 3 người: Quân, Tú, anhpd. Code chung repo này (BE) và `BaseWeb-Jujitsu/` (FE).

## Tech stack

| Phần | Công nghệ |
|---|---|
| Monorepo | Nx 24, npm workspaces, TypeScript 6 |
| Backend | NestJS 11; 5 service: `gateway`, `identity`, `commerce`, `competition`, `scoring` |
| SQL | PostgreSQL + TypeORM (identity, competition, commerce) |
| NoSQL | MongoDB + Mongoose (scoring, nội dung của competition/commerce) |
| Cache, message | Redis, RabbitMQ |
| Test, lint | Jest, ESLint, Prettier |
| Frontend | Next.js 16, React 19, Tailwind 4, TanStack Query |

## Database dùng chung trên VPS

- Cả nhóm kết nối thẳng tới DB trên VPS qua Tailscale; máy dev không chạy Docker cho DB. Chuỗi kết nối để trong `.env`
  (không commit), xem [rules/ha-tang-docker.md](rules/ha-tang-docker.md).
- Schema đang sửa trực tiếp trên DB chung: một người sửa, cả nhóm thấy ngay, nên hiện chưa dùng migration. Tạo file
  migration vẫn được nếu tiện. Sửa schema xong thì báo nhóm và sửa entity cho khớp.
- Giữ `synchronize: false`: bật lên thì app của người đang chạy entity cũ có thể xóa cột trên DB chung.
- DB chung chứa dữ liệu của cả nhóm: không DROP, TRUNCATE hay xóa hàng loạt khi chưa hỏi.

## Quy tắc riêng của repo

Trước khi làm việc thuộc danh mục dưới đây, đọc file `rules/` tương ứng. Quy tắc ở `rules/` ưu tiên hơn mặc định của Nx.

| Danh mục | Đọc khi | File |
|---|---|---|
| Tạo app | `nx g @nx/nest:application`, thêm service | [rules/tao-app.md](rules/tao-app.md) |
| Tạo lib | `nx g @nx/js:library` / `@nx/nest:library`; sửa `package.json` của lib | [rules/tao-lib.md](rules/tao-lib.md) |
| Import, phụ thuộc | Import `@org/*`; thêm/bỏ dependency; cài npm | [rules/import-phu-thuoc.md](rules/import-phu-thuoc.md) |
| Task | Sửa `targets`, `targetDefaults`, `dependsOn`, `inputs` | [rules/task.md](rules/task.md) |
| Hạ tầng, deploy | Sửa `.env`, chuỗi kết nối; deploy lên VPS | [rules/ha-tang-docker.md](rules/ha-tang-docker.md) |
| Trước commit | **Mọi** commit | [rules/truoc-commit.md](rules/truoc-commit.md) |
| Sự cố | Task, cache, import chạy sai | [rules/xu-ly-su-co.md](rules/xu-ly-su-co.md) |

Những luật hay bị vi phạm nhất:

1. Import theo từng file `@org/<lib>/<file>`, không `@org/<lib>`; lib không có `src/index.ts`.
2. Service không import code của service khác; dùng chung qua `libs/`, gọi nhau lúc chạy qua TCP hoặc RabbitMQ.
3. `npx nx sync:check` và `npx nx run-many -t lint test build typecheck` phải pass trước khi commit.
4. Hạn chế tạo file `.spec.ts`: chỉ viết khi được yêu cầu hoặc logic dễ sai.

## Comment và giải thích

Người đọc là sinh viên mới làm quen microservice.

- Comment nói **vì sao** và **dữ liệu đi đâu**, không lặp lại tên hàm.
- Luồng đi qua nhiều file: đánh số ①②③ kèm tên file, chú thích ngắn sau `←` bằng lời thường.
- Giải thích dài kết thúc bằng "Tóm lại 3 điều" theo thứ tự xảy ra.
