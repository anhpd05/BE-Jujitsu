# Kiểm tra trước khi commit

Áp dụng trước **mọi** commit.

```bash
npx nx sync:check                                 # references trong tsconfig đúng với phụ thuộc
npx nx run-many -t lint test build typecheck      # hoặc chỉ phần bị ảnh hưởng: npx nx affected -t lint test build typecheck
npx nx graph --print                              # (khi đổi phụ thuộc) cạnh đúng như mong đợi
```

- [ ] Hai lệnh đầu thành công. Không tắt rule lint, không xóa test kiểm hành vi thật để qua.
- [ ] Code mới (provider, guard, interceptor, hàm trong lib, service nghiệp vụ) có `*.spec.ts` kiểm hành vi đi kèm.
  Không viết spec cho code mẫu của generator, module rỗng hay code chỉ nối dây.
- [ ] `passWithNoTests` chỉ dành cho project còn là khung rỗng. Project có code thật đầu tiên thì viết spec và gỡ
  `passWithNoTests` khỏi `package.json` của project đó.
- [ ] Không có lib nào còn `src/index.ts` hoặc `exports` `"."`: `git ls-files 'libs/*/src/index.ts'` phải rỗng.
- [ ] Không commit `dist/`, `node_modules/`, `.nx/cache`, `.env`, `keys/` (đã có trong `.gitignore`).
- [ ] Không có secret trong diff: `git diff --cached | grep -iE "(api[_-]?key|token|password|secret|credential)"`.
- [ ] Conventional commits, tách theo loại: code (`feat`, `fix`, `refactor`) riêng với tài liệu (`docs`); file do
  generator sinh riêng với phần sửa tay sau đó.
- [ ] Đổi quyết định kiến trúc (lib mới, luật import, khuôn module) thì cập nhật `Docs/Architecture/06-cau-truc-ma-nguon.md`,
  thêm file ghi chép vào `Docs/Architecture/thay-doi/` và một dòng nhật ký ở `Docs/Architecture/README.md`.
