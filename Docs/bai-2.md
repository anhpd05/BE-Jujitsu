# Bài 2 — Lib được import và phụ thuộc thế nào

Ghi chép theo bài [Managing dependencies](https://nx.dev/docs/getting-started/tutorials/managing-dependencies), làm trên
chính repo này (13/11/2026). Mọi kết quả lệnh dưới đây là kết quả thật đã chạy.

## 1. Cơ chế trong một câu

`workspaces` chỉ chỗ → `name` đặt tên → `npm install` tạo liên kết → app khai `dependencies` và `import` → editor đọc
`src/`, lúc chạy thì đọc `dist/` (Nx tự build lib trước app).

| # | Ở đâu | Dòng | Ai làm |
|---|---|---|---|
| 1 | `package.json` gốc | `"workspaces": ["apps/*", "packages/*", "libs/*"]` | Mình viết. Chỉ ghi **thư mục chứa project**, thêm lib mới không phải sửa |
| 2 | `libs/constants/package.json` | `"name": "@org/constants"` | Generator viết. Đây là tên để import |
| 3 | `node_modules/@org/constants` | Liên kết trỏ về **thư mục** `libs/constants` | `npm install` tự tạo, không sửa tay |
| 4 | `apps/identity/package.json` | `"dependencies": { "@org/constants": "*" }` | Mình viết khi app bắt đầu dùng lib. npm ghi `"*"`; pnpm, yarn ghi `"workspace:*"` |
| 5 | Code của app | `import { ... } from '@org/constants/<tên-file>'` (theo từng file, xem mục 2) | Mình viết |

Kiểm tra bước 3 trên máy:

```text
$ ls -la node_modules/@org/
constants -> D:\ClaudeCGV\BTL-vijj\BE-Jujitsu\libs\constants
guards    -> D:\ClaudeCGV\BTL-vijj\BE-Jujitsu\libs\guards
... (đủ 14 project: 5 app identity, gateway, scoring, competition, commerce và 9 lib)
```

Lib **không được chép, không tải từ npm, không publish** (`"private": true`). `node_modules/@org/<lib>` chỉ là liên kết,
nên sửa code trong `libs/` là sửa thẳng code mà app dùng.

## 2. Import theo từng file (subpath exports) và đọc `src/` hay `dist/`

**Quy ước của repo (13/11/2026): import thẳng tới file, không dùng `index.ts` gom chung (barrel).**

```ts
import { TCP_SERVICES } from '@org/configuration/tcp.config';   // chỉ nạp tcp.config
```

Lý do: barrel `index.ts` export mọi thứ, nên import một thứ là Node **nạp mọi file** mà barrel export lúc chạy (kéo theo
cả `typeorm`, `amqplib`… nếu file đó dùng), dễ import vòng tròn, và nhìn import không biết code nằm file nào. Import theo
file thì chỉ nạp đúng file đó và đọc là biết vị trí: `@org/configuration/tcp.config` → `libs/configuration/src/lib/tcp.config.ts`.

`package.json` của **mọi lib** khai `exports` dạng `"./*"`, và **không còn** `src/index.ts`, `main`, `module`, `types`:

```jsonc
// libs/configuration/package.json
"exports": {
  "./package.json": "./package.json",
  "./*": {
    "@org/source": "./src/lib/*.ts",   // editor và TypeScript đọc mã nguồn
    "types": "./dist/lib/*.d.ts",
    "import": "./dist/lib/*.js",
    "default": "./dist/lib/*.js"        // Node lúc chạy đọc bản đã build
  }
}
```

`*` thay cho tên file trong `src/lib/` (không có đuôi). Thư mục con cũng được: `src/lib/permissions/catalog.ts` →
`@org/constants/permissions/catalog`.

- `tsconfig.base.json` có `"customConditions": ["@org/source"]`, nên **TypeScript và editor** đi vào `src/lib/*.ts`:
  Go to definition nhảy vào file `.ts` của lib, sửa lib là thấy ngay.
- **Node** không biết điều kiện `@org/source`, nên lấy `default` là `dist/lib/*.js`.
- Import cả gói `@org/configuration` (không có `/tên-file`) **bị chặn**, không ai lỡ quay lại kiểu barrel:

```text
$ node -e "require.resolve('@org/configuration')"
ERR_PACKAGE_PATH_NOT_EXPORTED
$ node -e "require.resolve('@org/configuration/database.env')"
D:\ClaudeCGV\BTL-vijj\BE-Jujitsu\libs\configuration\dist\lib\database.env.js
```

Đã thử thật trên repo (rồi gỡ code thử): `identity` khai `"@org/configuration": "*"`, import
`@org/configuration/tcp.config` và `@org/configuration/configuration.module`, kết quả:

| Kiểm tra | Kết quả |
|---|---|
| `nx run identity:typecheck` | Thành công (TypeScript tìm được kiểu qua subpath) |
| `nx build identity` | `webpack compiled successfully`; `dist/main.js` chỉ có `require("@org/configuration/tcp.config")`, không chứa code lib (5,4 KB) |
| `node dist/main.js` | In `subpath ok: TCP_COMPETITION_SERVICE`, `ConfigurationModule dependencies initialized`, `Nest application successfully started` |
| `nx graph --print` | `identity` có cạnh `{"target": "configuration", "type": "static"}` |
| `nx sync` | Tự thêm `references` tới `libs/configuration/tsconfig.lib.json` vào `apps/identity/tsconfig.app.json` |

Bài Nx gọi kiểu lib này là **buildable library**: export bản build, kèm một điều kiện trỏ về mã nguồn cho editor (bài
đặt tên điều kiện là `development`, repo này tên là `@org/source`, cơ chế như nhau). Repo dùng buildable vì image Docker
cần `dist/` của lib (`Docs/Architecture/07`). Webpack của app để lib buildable **ở ngoài** bundle, nên build app không
nặng thêm theo số file của lib.

`dist/` là **bản chụp** lúc build: sửa `src/` thì `dist/` không tự đổi cho tới lần build sau.

## 3. Build và serve với lib

| | App (`identity`, `gateway`) | Lib (`constants`, `guards`…) |
|---|---|---|
| `build` | webpack: `src/main.ts` → `dist/main.js` | tsc: `src/**/*.ts` → `dist/**/*.js` + `.d.ts` |
| `serve` | Có: build bản development rồi Node chạy `dist/main.js`, không tự dừng | **Không có**: lib không có `main.ts`, không mở cổng; muốn chạy code lib thì serve app import nó |

Không phải tự build lib trước app: target `build` có `"dependsOn": ["^build"]` (thấy trong `nx graph`), nghĩa là build
các project mình phụ thuộc trước. Ví dụ khi `identity` đã khai `@org/constants`, `nx build identity` sẽ chạy
`constants:build` trước.

## 4. Nx biết ai phụ thuộc ai bằng cách nào

Nx đọc hai nguồn, không cần cấu hình thêm:

1. `dependencies` trong `package.json` của project.
2. Câu `import` trong code JS/TS.

Hiện trạng (`npx nx graph --print`):

```json
"dependencies": {
  "configuration": [], "interceptors": [], "middlewares": [], "decorators": [],
  "@org/contracts": [], "constants": [], "messaging": [],
  "identity": [], "gateway": [], "guards": [], "utils": []
}
```

Tất cả rỗng: **đúng**, vì chưa app nào khai `@org/<lib>` và code app mới là mẫu của generator. Liên kết trong
`node_modules` có sẵn nhưng không đủ để Nx vẽ cạnh; phải có bước 4 hoặc 5 ở mục 1.

Thử để thấy cạnh xuất hiện:

```bash
# 1. apps/identity/package.json → "dependencies": thêm "@org/configuration": "*"
npm install
# 2. Trong code của identity:
#      import { TCP_SERVICES } from '@org/configuration/tcp.config';
npx nx sync              # cập nhật references trong tsconfig của app
npx nx graph --print     # identity có cạnh tới configuration
npx nx graph             # mở sơ đồ trên trình duyệt
```

Không thấy cạnh thì kiểm tra:

| Kiểm tra | Phải thấy |
|---|---|
| Đường dẫn import | `"name"` của lib + `/` + tên file trong `src/lib/` không đuôi: `@org/configuration/tcp.config`. Không viết `@org/configuration` (bị chặn), `configuration/...` hay `libs/configuration/...` |
| `package.json` của app | Có `"@org/constants": "*"` |
| `node_modules/@org/constants` | Là liên kết tới `libs/constants` (chạy lại `npm install` nếu thiếu) |
| `tsconfig.json` gốc | Có `references` tới project đó. Không sửa tay: Nx tự đồng bộ qua `@nx/js:typescript-sync` |

**Nx chỉ theo dõi, không cài gói.** Cài và tạo liên kết là việc của npm.

## 5. Vì sao repo này không có `paths` như einvoice của thầy

`einvoice-backend/tsconfig.base.json` có:

```jsonc
"paths": { "@common/configuration/*": ["libs/configuration/src/lib/*"], ... }
```

Đó là cách nối **khác**, không phải phần bị thiếu:

| | einvoice: `paths` | BE-Jujitsu: npm workspaces |
|---|---|---|
| Ai đổi `@xxx` thành đường dẫn | TypeScript, đọc `paths` lúc biên dịch | npm tạo liên kết; Node và TypeScript tìm như gói npm thường |
| Lúc chạy | Node không hiểu `paths`, nên webpack gộp code lib vào app | Node tự tìm qua `node_modules`, lib build riêng ra `dist/` |
| Import tới đâu | Bất kỳ file: `@common/configuration/tcp.config` | Bất kỳ file trong `src/lib/` nhờ `exports` `"./*"`: `@org/configuration/tcp.config` |
| Lib có `package.json` | Không (chỉ `project.json`) | Có |

Không thêm `paths` vào repo này: hai cơ chế cùng nối một lib dễ lệch nhau (một bên đọc `src/`, một bên đọc `dist/`).
Generator Nx 24 cũng chỉ thêm `paths` khi repo **không** dùng kiểu workspace này. Cách viết import thì giống thầy
(`@org/configuration/tcp.config` so với `@common/configuration/tcp.config`), chỉ khác cơ chế phía sau.

## 6. `@nx/js` hay `@nx/nest` khi tạo lib

Tiêu chí: **code của lib có dùng decorator của Nest không** (`@Injectable()`, `@Module()`, `@Catch()`), không phải "có
logic hay không".

- `@nx/nest:library` gọi lại `@nx/js:library`, rồi bật `experimentalDecorators`, `emitDecoratorMetadata` trong
  `tsconfig.lib.json` (Nest cần để biết tiêm gì vào constructor) và sinh `<tên>.module.ts`.
- `withTimeout()` có logic nhưng là hàm thường → `utils` dùng `@nx/js`.
- `PermissionGuard` có `@Injectable()` và nhận `Reflector` qua constructor → `guards` dùng `@nx/nest`.

| `@nx/js` | `@nx/nest` (`--buildable`) |
|---|---|
| `constants`, `utils`, `contracts` | `configuration`, `guards`, `decorators`, `interceptors`, `middlewares`, `messaging` |

## 7. Một phiên bản cho cả repo

Bài Nx gọi là *single version policy*: mỗi thư viện ngoài chỉ một phiên bản trong cả monorepo. npm không có "catalog" như
pnpm, yarn, bun, nên khai mọi thư viện ở `package.json` gốc. Repo này đang đúng: `@nestjs/common ^11.0.0` ở gốc trùng
bản trong `apps/identity/package.json`. Cài thư viện mới thì cài ở gốc (xem lý do ở `Docs/Architecture/07`, mục image).

## 8. Ba điều cần nhớ sau bài 2

> **1.** Lib là gói npm nội bộ: `name` để gọi, npm tạo liên kết, app khai `"@org/<lib>": "*"` rồi import **theo từng file**: `@org/<lib>/<tên-file>`.
>
> **2.** Editor đọc `src/` (điều kiện `@org/source`), Node đọc `dist/`. `dependsOn: ["^build"]` lo việc build lib trước app.
>
> **3.** Nx vẽ quan hệ từ `dependencies` và `import`; đồ thị đang rỗng là đúng cho tới khi app bắt đầu dùng lib.
