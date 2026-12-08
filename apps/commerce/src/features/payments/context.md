# Payments

Thanh toán qua cổng SePay (PG): form thanh toán đã ký, IPN, trang trả về, job hủy đơn hết hạn.

## Dữ liệu sở hữu

- Bảng `payments`: mỗi khoản SePay báo về; unique (`provider`, `provider_transaction_id` = `transaction.id`).
  `result` `APPLIED` / `LATE_REFUND_REQUIRED` / `AMOUNT_MISMATCH`.

## API (prefix `/api/commerce`)

| Method | Path                                    | Ai gọi                                   |
| ------ | --------------------------------------- | ---------------------------------------- |
| POST   | `/me/orders/:code/checkout`             | Fan: `{action_url, fields, html}`        |
| POST   | `/payments/sepay/ipn`                   | SePay (`@Public`, header `X-Secret-Key`) |
| GET    | `/payments/sepay/return/:result?order=` | Công khai (trang HTML cho WebView)       |

## Phụ thuộc

- `orders` (`OrdersService`). SDK `sepay-pg-node` (ký form). Env `SEPAY_*`, `PUBLIC_API_URL`.

## Luật nghiệp vụ chính

- Chỉ IPN đổi trạng thái tiền (trang success chỉ hiển thị). Nhận `ORDER_PAID` + `CAPTURED` + `APPROVED`, so tiền = `total`.
- Một transaction: ghi payment (trùng → bỏ qua, 200), khóa đơn, chờ → `PAID`, đã hủy → `REFUND_PENDING`.
- Sai secret 401; mã đơn lạ, lệch tiền: 200 (lỗi vĩnh viễn); lỗi DB: 500 để SePay gửi lại.
- Job mỗi phút: đơn quá 15 phút → hỏi SePay; đã thu → gia hạn chờ IPN; chưa → `CANCELLED` (SYSTEM) + trả kho; không
  hỏi được thì đợi, quá hạn 30 phút thì vẫn hủy.
