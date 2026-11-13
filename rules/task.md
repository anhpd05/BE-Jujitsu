# Cấu hình task Nx

Áp dụng khi thêm hoặc sửa task (`"nx".targets` trong `package.json`, `targetDefaults` trong `nx.json`).

- [ ] Ưu tiên task do plugin sinh (`build`, `serve`, `test`, `lint`, `typecheck`); chỉ thêm task riêng khi có việc riêng
  (ví dụ `migrate`). Thứ tự ưu tiên cấu hình: plugin < `targetDefaults` < project.
- [ ] Ghi đè `dependsOn` hay `inputs` mà muốn giữ phần đang có thì dùng `"..."`: `"dependsOn": ["...", "lint"]`. Không có
  `"..."` là mất `^build`.
- [ ] Task chạy mãi (server) đánh `"continuous": true`.
- [ ] Không bật cache cho task phụ thuộc mạng, giờ hệ thống, số ngẫu nhiên.
- [ ] Kiểm tra sau khi sửa: `npx nx show target <project>:<task>`.
