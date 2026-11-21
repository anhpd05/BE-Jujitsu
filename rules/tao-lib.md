# Tạo lib mới

Áp dụng khi chạy `nx g @nx/js:library` hoặc `nx g @nx/nest:library`. Lý do: `Docs/bai-2.md` mục 2, 6.

## Chọn generator

Theo **code của lib có dùng decorator của Nest không** (`@Injectable()`, `@Module()`, `@Catch()`), không theo "có logic
hay không":

| Lib chứa | Generator |
|---|---|
| Hằng số, kiểu dữ liệu, hàm thường (`constants`, `contracts`, `utils`) | `@nx/js:library` |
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

- [ ] Riêng lib `@nx/nest`: generator **không** khai `@nestjs/common` dù `<tên>.module.ts` import nó, và **không sinh
  file test nào** (jest báo `0 matches`, `test` lỗi). Thêm vào `libs/<tên>/package.json`:

```jsonc
"dependencies": {
  "@nestjs/common": "^11.0.0",   // cùng phiên bản với package.json gốc
  "tslib": "^2.3.0"
},
"devDependencies": {
  "@nestjs/testing": "^11.0.0"   // test bên dưới dùng
}
```

  rồi viết `libs/<tên>/src/lib/<tên>.module.spec.ts`, kiểm module dựng được qua DI của Nest (bắt lỗi provider thiếu phụ
  thuộc, decorator sai):

```ts
import { Test } from '@nestjs/testing';
import { TenModule } from './<tên>.module';

describe('TenModule', () => {
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [TenModule] }).compile();
    expect(moduleRef.get(TenModule)).toBeInstanceOf(TenModule);
    await moduleRef.close();
  });
});
```

- [ ] **Không dùng `passWithNoTests`** để qua test: lib nào cũng phải có ít nhất một file `*.spec.ts` chạy thật. Thêm
  provider, guard, hàm mới vào lib thì viết test cho hành vi đó cạnh file (`*.spec.ts`).
- [ ] `npm install`, rồi `npx nx run-many -t lint test build -p <tên>` chạy được.

## Không làm

- [ ] Không tạo lib chứa entity TypeORM hay schema Mongoose dùng chung (trái "mỗi service một kho riêng", R4). Entity nằm
  trong module dùng nó: `apps/<app>/src/modules/<module>/entities/`.
- [ ] Lib mới chưa có trong bảng `libs/` của `Docs/Architecture/06-cau-truc-ma-nguon.md` thì cập nhật bảng đó.
