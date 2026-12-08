# Orders

Đơn hàng cửa hàng: fan đặt từ giỏ, admin duyệt → giao → đã giao, hủy, xác nhận hoàn tiền.

## Dữ liệu sở hữu

- Bảng `shop_orders`, `shop_order_items` (tên, giá chụp lúc đặt). `code` = `DH` + yymmdd + 8 ký tự (gửi SePay làm
  `order_invoice_number`). Unique (`user_id`, `idempotency_key`).

## API (prefix `/api/commerce`)

| Method | Path                                                    | Ai gọi                                 |
| ------ | ------------------------------------------------------- | -------------------------------------- |
| POST   | `/me/orders` (header `Idempotency-Key`)                 | Fan                                    |
| GET    | `/me/orders`, `/me/orders/:code`                        | Fan                                    |
| POST   | `/me/orders/:code/cancel`, `/me/orders/:code/complete`  | Fan                                    |
| GET    | `/admin/orders`, `/admin/orders/:code`                  | `ORDERS_LIST`, `_DETAIL`               |
| POST   | `/admin/orders/:code/{approve,ship,deliver,complete}`   | `ORDERS_APPROVE/SHIP/DELIVER/COMPLETE` |
| POST   | `/admin/orders/:code/cancel`, `/refund` (note bắt buộc) | `ORDERS_CANCEL`, `_REFUND`             |

## Phụ thuộc

- `cart`, `products`. Được dùng bởi `payments` (ghi PAID, job hết hạn).

## Luật nghiệp vụ chính

- Đặt đơn = một transaction: trừ kho `UPDATE … WHERE stock >= n` (409 `OUT_OF_STOCK`), ghi đơn, bỏ món khỏi giỏ.
- `PENDING_PAYMENT` → `PAID` (chỉ IPN) → `APPROVED` → `SHIPPING` → `DELIVERED` → `COMPLETED`; sai bước → 409 `ORDER_STATUS_INVALID`.
- Hủy chưa trả → `CANCELLED` + trả kho; admin hủy đã trả → `REFUND_PENDING` + trả kho, trừ `sold` → `REFUNDED` khi xác nhận.
- Mọi bước khóa dòng đơn `FOR UPDATE` để không đè IPN.
