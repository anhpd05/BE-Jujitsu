# Products

Sản phẩm (dòng) và biến thể (size, màu) của cửa hàng: admin quản lý trên CMS, fan xem trên app.

## Dữ liệu sở hữu

- Bảng `products`, `product_variants` (xóa mềm). Tên biến thể unique trong sản phẩm, không phân biệt hoa thường
  (`uq_product_variants_product_name_ci`, index viết tay). `tag` enum `HOT`/`POPULAR`/`NEW`.

## API (prefix `/api/commerce`)

| Method         | Path                                       | Ai gọi                               |
| -------------- | ------------------------------------------ | ------------------------------------ |
| GET            | `/public/products`, `/public/products/:id` | Công khai (đang bán)                 |
| GET            | `/admin/products`, `/admin/products/:id`   | `PRODUCTS_LIST`, `_DETAIL`           |
| POST           | `/admin/products` (kèm `variants`)         | `PRODUCTS_CREATE`                    |
| PATCH / DELETE | `/admin/products/:id`                      | `PRODUCTS_UPDATE`, `_DELETE`         |
| POST           | `/admin/products/:id/variants`             | `PRODUCT_VARIANTS_CREATE`            |
| PATCH / DELETE | `/admin/variants/:id`                      | `PRODUCT_VARIANTS_UPDATE`, `_DELETE` |

## Phụ thuộc

- Được dùng bởi `cart`, `orders` (export `TypeOrmModule` → `Repository<ProductVariant>`).

## Luật nghiệp vụ chính

- `stock` trừ khi fan đặt đơn (orders), cộng lại khi hủy; `sold`/`total_sold` cộng khi đơn được thanh toán.
- Biến thể đã bán không xóa được (409 `VARIANT_SOLD`), sản phẩm đã bán không xóa được (409 `PRODUCT_HAS_SALES`): ngừng bán.
- Trang công khai chỉ có sản phẩm và biến thể `is_active`; xem chi tiết cộng `view_count`.
