# Cart

Giỏ hàng của fan lưu trên server (đổi máy vẫn còn).

## Dữ liệu sở hữu

- Bảng `cart_items` (xóa mềm): `user_id` (id fan trong JWT, không khóa ngoại), `variant_id`, `quantity`; unique
  (fan, biến thể) giữa món chưa xóa.

## API (prefix `/api/commerce`, token fan `@UserRoute`)

| Method | Path                        | Việc                      |
| ------ | --------------------------- | ------------------------- |
| GET    | `/me/cart`                  | Giỏ + tạm tính            |
| PUT    | `/me/cart/items/:variantId` | Đặt số lượng (0 = bỏ món) |
| DELETE | `/me/cart`                  | Bỏ hết                    |

## Phụ thuộc

- `products` (`Repository<ProductVariant>`). Được dùng bởi `orders` (đọc giỏ khi đặt, bỏ món đã đặt).

## Luật nghiệp vụ chính

- Chỉ kiểm tồn kho khi thêm (409 `OUT_OF_STOCK`), không giữ hàng; tối đa 50 món, 99 cái mỗi món.
- Món ngừng bán / đã xóa / thiếu hàng trả `available: false`, không tính vào tạm tính.
