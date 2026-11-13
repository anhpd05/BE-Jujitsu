## 1. "Liên kết giữa các project" nằm ở file nào

Nói gọn: liên kết là cách để **app này import được code của lib kia**. Ví dụ `identity` muốn dùng code trong `contracts`. Liên kết được khai ở 4 chỗ:

| #   | File                          | Dòng cần có                                        | Vai trò                                                              |
| --- | ----------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | `package.json` ở gốc          | `"workspaces": ["apps/*", "packages/*", "libs/*"]` | Chỉ cho npm biết các project nằm ở đâu                               |
| 2   | `libs/contracts/package.json` | `"name": "@org/contracts"`                         | Tên mà các project khác dùng để import                               |
| 3   | `apps/identity/package.json`  | `"dependencies": { "@org/contracts": "*" }`        | Khai báo rằng identity cần dùng contracts. **Hiện chưa có dòng này** |
| 4   | `node_modules/@org/contracts` | Symlink trỏ tới `libs/contracts`                   | Do `npm install` tự tạo, không sửa tay                               |

Khi đủ 4 chỗ trên, trong code của identity bạn viết được:

```ts
import { contracts } from '@org/contracts/contracts'; // theo từng file, xem bai-2.md mục 2
```

Node đi theo symlink và đọc code trong `libs/contracts`, không tải gì từ npm.

**Vì sao quan trọng:** bài 1 ghi rằng Nx dùng **chính các quan hệ này** để biết project nào phụ thuộc project nào. Thiếu liên kết thì import báo lỗi, và Nx cũng không biết hai project có liên quan với nhau.

Lưu ý: ví dụ trong bài viết `"workspace:*"`. Đó là cú pháp của pnpm và yarn. Bạn dùng npm, mà npm không hiểu `workspace:`, nên ghi `"*"`.

Còn một chỗ liên kết nữa là `references` trong các file tsconfig, giúp TypeScript và editor hiểu kiểu dữ liệu giữa các project. Bài 2 (Managing dependencies) sẽ dạy cách khai dependency cho đúng, nên tạm thời bạn chỉ cần nhớ bảng trên.

## 2. Webpack là gì

Webpack là **công cụ đóng gói (bundler)**. Node không chạy trực tiếp được file `.ts`, nên trước khi chạy phải build:

```text
src/main.ts + app.module.ts + app.controller.ts + ...   --webpack-->   dist/main.js   --node-->  chạy app
```

Đọc file `apps/identity/webpack.config.js` của bạn:

| Dòng                              | Nghĩa                                                 |
| --------------------------------- | ----------------------------------------------------- |
| `main: './src/main.ts'`           | Bắt đầu đọc từ file này, rồi lần theo các lệnh import |
| `compiler: 'tsc'`                 | Dùng TypeScript để dịch `.ts` sang `.js`              |
| `tsConfig: './tsconfig.app.json'` | Cấu hình TypeScript dùng khi dịch                     |
| `target: 'node'`                  | Kết quả chạy trên Node, không chạy trên trình duyệt   |
| `assets: ['./src/assets']`        | Chép nguyên thư mục này vào bản build                 |
| `output.path: .../dist`           | Kết quả nằm ở `apps/identity/dist/`                   |

Liên hệ với câu hỏi trước: `@nx/webpack/plugin` trong `nx.json` thấy project có file `webpack.config.js` nên tự gắn task `build` và `serve` cho project đó. Bạn chỉ cần biết đến đây. Chạy task sẽ học ở bài 4.

## 3. Ba điều quan trọng nhất cần nhớ sau bài 1

> **1. Workspace và project**
> Thư mục có `nx.json` là workspace. Nx tự tìm project qua `package.json` (hoặc `project.json`). Tên project lấy từ `"nx": { "name": ... }` nếu có (repo này dùng tên ngắn, ví dụ `identity`); không có thì lấy `"name"` của package (ví dụ `@org/contracts`). Không cần đăng ký project ở đâu cả.
>
> **2. Liên kết = `workspaces` + `name` + `dependencies` + `npm install`**
> Đủ 4 thứ đó thì npm tạo symlink, và bạn import lib nội bộ như một gói npm (`@org/contracts`). Nx dùng chính các quan hệ này để biết project nào phụ thuộc project nào.
>
> **3. Tạo project bằng generator, chạy `--dry-run` trước**
> Dùng `nx g @nx/nest:application apps/<tên>`. Generator tạo đủ bộ khung và đăng ký plugin vào `nx.json`. Plugin (ví dụ webpack) tự gắn task `build` và `serve`, nên bạn không phải tự viết.

Trước khi sang bài 2, bạn nhớ commit lại, vì `apps/identity` và các file đã sửa vẫn chưa được commit. Xong thì nhắn "bài 2", mình sẽ đọc bài [Managing dependencies](https://nx.dev/docs/getting-started/tutorials/managing-dependencies) và dạy tiếp trên repo này. Bài đó sẽ thêm dòng thứ 3 trong bảng ở mục 1 (`"@org/contracts": "*"`) cho identity.

---

Bạn hiểu gần đúng. Có 3 chỗ cần chỉnh lại cho chính xác:

**1. `package.json` ở gốc, trường `workspaces`**

- Đúng: trường này khai báo nơi chứa các project như app và lib.
- Chỉnh: nó chỉ ghi **thư mục chứa project** (`apps/*`, `libs/*`), không ghi tên từng app. Tạo thêm `apps/commerce` thì không phải sửa dòng này.
- Phân biệt thêm: theo Nx, "workspace" là thư mục có `nx.json`. Còn `workspaces` trong `package.json` là tính năng của npm. Nx dựa vào tính năng đó để tìm project.

**2. Mỗi app hoặc lib có `package.json` riêng**

- Đúng: `"name"` là tên package, dùng để import (`@org/identity`, `@org/contracts`). Tên project Nx để gọi lệnh thì app trong repo này đặt ngắn ở `"nx": { "name": "identity" }`, nên chạy `npx nx serve identity`; lib chưa đặt `nx.name` thì tên project vẫn là `@org/contracts`.
- Đúng: `"dependencies"` ghi project đó cần dùng gì. Có thể là gói tải từ npm (`@nestjs/common`) hoặc lib trong repo (`@org/contracts`).
- Chỉnh: **không phải project nào cũng có `webpack.config.js`.** File này chỉ có ở app cần build ra file chạy được, như `apps/identity`. Lib `libs/contracts` không có webpack, vì lib được TypeScript dịch thẳng theo `tsconfig.lib.json` (qua plugin `@nx/js/typescript` trong `nx.json`).

**3. Symlink trong `node_modules`**

- Đúng: phải đủ 4 thứ thì mới import được: `workspaces` + `name` + `dependencies` + `node_modules`.
- Chỉnh: bạn chỉ **tự viết 3 thứ đầu**. Thứ tư (symlink) do `npm install` tự tạo, bạn không sửa tay.
- Chỉnh: code dùng chung nên **đặt trong lib, để app import lib**. Không nên để service này import thẳng code của service khác, ví dụ `commerce` import từ `apps/identity`. Repo einvoice của thầy cũng làm vậy: mọi thứ dùng chung đều nằm trong `libs/`.

Tóm lại thành một câu:

> Muốn app dùng code của lib thì cần **(1)** `workspaces` ở `package.json` gốc trỏ tới thư mục chứa lib, **(2)** lib có `"name"`, **(3)** app ghi tên lib vào `"dependencies"`. Sau đó chạy `npm install` để npm tạo symlink, rồi import bằng tên kèm file: `import ... from '@org/contracts/<tên-file>'` (quy ước import theo từng file, xem `bai-2.md` mục 2).

Bước 3 (khai `dependencies`) là phần chính của bài 2. Khi bạn đã commit xong, nhắn "bài 2" để học tiếp.
