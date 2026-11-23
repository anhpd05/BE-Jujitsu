# Tạo lib mới

Áp dụng khi chạy `nx g @nx/js:library` hoặc `nx g @nx/nest:library`. Lý do: `Docs/bai-2.md` mục 2, 6.

## Chọn generator

Theo **code của lib có dùng decorator của Nest không** (`@Injectable()`, `@Module()`, `@Catch()`), không theo "có logic
hay không":

| Lib chứa                                                                                                                          | Generator          |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Hằng số, kiểu dữ liệu, hàm thường (`constants`, `contracts`, `utils`)                                                             | `@nx/js:library`   |
| Guard, interceptor, middleware, module Nest (`configuration`, `guards`, `decorators`, `interceptors`, `middlewares`, `messaging`) | `@nx/nest:library` |

```bash
# TypeScript thuần
npx nx g @nx/js:library   libs/<tên> --name=<tên> --importPath=@org/<tên> --bundler=tsc --unitTestRunner=jest --linter=eslint --dry-run
# Có decorator của Nest
npx nx g @nx/nest:library libs/<tên> --name=<tên> --importPath=@org/<tên> --buildable --strict --target=es2021 --unitTestRunner=jest --linter=eslint --dry-run
```

## Bắt buộc sửa ngay sau khi generate

Generator vẫn sinh kiểu barrel và thiếu khai báo; repo này không dùng barrel.

- [ ] Xóa `libs/<tên>/src/index.ts`.
- [ ] Trong `libs/<tên>/package.json`: xóa `main`, `module`, `types`; thay `exports` bằng:

```jsonc
"exports": {
  "./package.json": "./package.json",
  "./*": {
    "@org/source": "./src/lib/*.ts",
    "types": "./dist/lib/*.d.ts",
    "import": "./dist/lib/*.js",
    "default": "./dist/lib/*.js"
  }
}
```

- [ ] Riêng lib `@nx/nest`: generator **không** khai `@nestjs/common` dù `<tên>.module.ts` import nó. Thêm vào
      `libs/<tên>/package.json`:

```jsonc
"dependencies": {
  "@nestjs/common": "^11.0.0",   // cùng phiên bản với package.json gốc
  "tslib": "^2.3.0"
},
"devDependencies": {
  "@nestjs/testing": "^11.0.0"   // khi viết test có dựng module Nest
}
```

- [ ] Lib mới còn là khung rỗng thì jest báo `0 matches` và `test` lỗi. Xóa file spec mẫu của generator (không viết
      spec cho module rỗng), rồi bật `passWithNoTests` trong `libs/<tên>/package.json`:

```jsonc
"nx": {
  "name": "<tên>",
  "targets": { "test": { "options": { "passWithNoTests": true } } }
}
```

- [ ] Thêm provider, guard, hàm thật đầu tiên vào lib thì viết test cho hành vi đó cạnh file (`*.spec.ts`) và gỡ
      `passWithNoTests`.
- [ ] `npm install`, rồi `npx nx run-many -t lint test build -p <tên>` chạy được.

## Không làm

- [ ] Không tạo lib chứa entity TypeORM hay schema Mongoose dùng chung (trái "mỗi service một kho riêng", R4). Entity nằm
      trong module dùng nó: `apps/<app>/src/modules/<module>/entities/`.
      Ngoại lệ: abstract class chỉ khai cột dùng chung, không có `@Entity` (vd. `TimestampedEntity` trong `libs/configuration`).
      Mỗi service vẫn tự khai bảng của mình.
