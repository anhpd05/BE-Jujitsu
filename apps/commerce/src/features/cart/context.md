# Cart

Giỏ hàng của fan lưu trên server (Redis), đổi máy vẫn còn.

## Dữ liệu sở hữu

- Redis `redis-commerce`: hash `commerce:cart:<userId>` { id biến thể → số lượng }, hết hạn 30 ngày không ai đụng tới
  (`CART_TTL_SECONDS`). `userId` là id fan trong JWT. Không có bảng Postgres.
- `redis-commerce` không ghi xuống đĩa (`rules/ha-tang-docker.md`): giỏ mất khi Redis khởi động lại, trừ khi bật AOF.

## API (prefix `/api/commerce`, token fan `@UserRoute`)

| Method | Path                        | Việc                      |
| ------ | --------------------------- | ------------------------- |
| GET    | `/me/cart`                  | Giỏ + tạm tính            |
| PUT    | `/me/cart/items/:variantId` | Đặt số lượng (0 = bỏ món) |
| DELETE | `/me/cart`                  | Bỏ hết                    |

## Phụ thuộc

- `products` (`Repository<ProductVariant>`), `REDIS_CLIENT` (`@org/configuration/redis.module`). Được dùng bởi
  `orders` (`readQuantities` khi đặt, `removeItems` sau khi đơn đã chốt).

## Luật nghiệp vụ chính

- Chỉ kiểm tồn kho khi thêm (409 `OUT_OF_STOCK`), không giữ hàng; tối đa 50 món, 99 cái mỗi món.
- Món ngừng bán / đã xóa / thiếu hàng trả `available: false`, không tính vào tạm tính.
- Đặt đơn: đọc giỏ → transaction Postgres (trừ kho, ghi đơn) → **sau khi chốt** mới bỏ món khỏi giỏ. Lỗi Redis ở bước
  bỏ món chỉ ghi log, không làm hỏng đơn đã tạo.
