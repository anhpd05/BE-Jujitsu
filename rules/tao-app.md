# Tạo app mới (service NestJS)

Áp dụng khi chạy `nx g @nx/nest:application`. Chạy trong `BE-Jujitsu/`, qua `npx nx`.

```bash
npx nx g @nx/nest:application apps/<tên> --name=<tên> --unitTestRunner=jest --e2eTestRunner=none --dry-run
# xem danh sách file ổn thì chạy lại không có --dry-run
```

- [ ] `--name=<tên>` ngắn (`identity`, `gateway`…), để `nx serve <tên>` gọn. `"name"` trong `package.json` vẫn là
  `@org/<tên>`, không sửa.
- [ ] Sửa cổng mặc định trong `apps/<tên>/src/main.ts` (`process.env.PORT || 3000`) theo bảng cổng:
  `gateway` 3000, `identity` 3001, `competition` 3002 (+ TCP 4002),
  scoring live 3003, `commerce` 3004, scoring writer 3005.
- [ ] Không thêm `--frontendProject`, không tạo e2e (`apps/<tên>-e2e`).
- [ ] Tạo cây `src/` theo [cau-truc-app.md](cau-truc-app.md); xóa `app.controller.ts`, `app.service.ts` mẫu khi có
  feature đầu tiên.
- [ ] Chạy checklist [truoc-commit.md](truoc-commit.md).
