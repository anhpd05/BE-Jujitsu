# Import và phụ thuộc giữa project

Áp dụng khi viết `import` tới lib, thêm hoặc bỏ phụ thuộc giữa app và lib, cài thư viện ngoài. Lý do: `Docs/bai-2.md`.

- [ ] **Import theo từng file**, không import cả gói:

```ts
import { TCP_SERVICES } from '@org/configuration/tcp.config';   // đúng: chỉ nạp tcp.config
import { TCP_SERVICES } from '@org/configuration';              // sai: bị chặn (ERR_PACKAGE_PATH_NOT_EXPORTED)
```

  Đường dẫn = `@org/<lib>/` + đường dẫn file trong `src/lib/`, không có đuôi `.ts`
  (`src/lib/permissions/catalog.ts` → `@org/constants/permissions/catalog`).
- [ ] App dùng lib nào thì khai trong `apps/<app>/package.json`: `"dependencies": { "@org/<lib>": "*" }` (npm ghi `"*"`,
  không ghi `workspace:*`).
- [ ] Sau khi thêm hoặc bỏ phụ thuộc: `npm install` rồi `npx nx sync` (cập nhật `references` trong tsconfig của app).
- [ ] **Service không import code của service khác** (`apps/scoring` không import `apps/competition/...`). Dùng chung thì
  đưa vào lib; gọi nhau lúc chạy thì qua TCP (S1, S2) hoặc RabbitMQ (E1, E2), tên message và kiểu dữ liệu đặt ở
  `libs/constants`, `libs/contracts`. Danh sách lời gọi là danh sách đóng (`../Docs/kien-truc/03-giao-tiep-giua-service.md`).
- [ ] Không thêm `paths` vào `tsconfig.base.json` (repo nối lib bằng npm workspaces, không dùng path alias như einvoice).
- [ ] Thư viện ngoài (npm) cài ở `package.json` gốc, rồi khai lại trong `package.json` của app hoặc lib dùng nó; một
  phiên bản cho cả repo.
- [ ] Kiểm tra cạnh: `npx nx graph --print` có `<app> → <lib>`.
