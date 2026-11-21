# Xử lý khi Nx chạy không như mong đợi

| Triệu chứng | Lệnh |
|---|---|
| Không biết task lấy cấu hình từ đâu | `npx nx show project <tên>` / `npx nx show target <tên>:<task>` |
| Build không chạy lại dù đã sửa, hoặc chạy lại dù không sửa | Xem `inputs` trong `nx show target`; file `*.spec.ts` không nằm trong input của `build` |
| Thứ tự build sai | `npx nx build <app> --graph` (tab Tasks) |
| Import báo không tìm thấy | Xem [import-phu-thuoc.md](import-phu-thuoc.md): tên `@org/<lib>/<file>`, `dependencies`, `npm install`, `nx sync` |
| `lint` báo thiếu package trong `dependencies` (`@nx/dependency-checks`) | Khai package đó trong `package.json` của project, cùng phiên bản với gốc (gói chỉ test dùng thì vào `devDependencies`) |
| `test` báo `testMatch: ... 0 matches` | Project chưa có file `*.spec.ts`. Còn là khung rỗng: bật `passWithNoTests` (xem [tao-lib.md](tao-lib.md)); đã có code thật: viết test cho code đó |
| `test` báo `Nest can't resolve dependencies of X` | Provider `X` cần một class chưa được khai trong `providers` hoặc `imports` của module |
| Kết quả cũ, nghi cache | `npx nx reset` rồi chạy lại |
