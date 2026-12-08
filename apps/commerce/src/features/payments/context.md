# Payments

Thanh toán qua cổng SePay (PG): form thanh toán đã ký, IPN, trang trả về, job hủy đơn hết hạn.

## Dữ liệu sở hữu

- Bảng `payments`: mỗi khoản SePay báo về; unique (`provider`, `provider_transaction_id` = `transaction.id`).
  `result` `APPLIED` / `LATE_REFUND_REQUIRED` / `AMOUNT_MISMATCH`.
- Bảng `payment_ipn_logs`: mỗi lần IPN được gọi một dòng (không unique), kể cả sai secret, bỏ qua, gửi trùng. Ghi
  `forwarded_for`, `secret_valid`, `notification_type`, `order_code`, `provider_transaction_id`, `payload`, `outcome`
  (`RECEIVED` → `INVALID_SECRET` / `IGNORED` / `ORDER_NOT_FOUND` / `APPLIED` / `AMOUNT_MISMATCH` /
  `LATE_REFUND_REQUIRED` / `DUPLICATE` / `ERROR`), `error`. Không lưu giá trị `X-Secret-Key`. Dòng còn `RECEIVED` là
  request bị ngắt giữa chừng.

## API (prefix `/api/commerce`)

| Method | Path                                    | Ai gọi                                                     |
| ------ | --------------------------------------- | ---------------------------------------------------------- |
| POST   | `/me/orders/:code/checkout`             | Fan: `{action_url, fields, html}`                          |
| POST   | `/payments/sepay/ipn`                   | SePay (`@Public`, header `X-Secret-Key`)                   |
| GET    | `/payments/sepay/return/:result?order=` | Công khai: trang HTML SePay đưa fan về (WebView)           |
| GET    | `/payments/sepay/status/:code`          | Công khai: `{order_code, status}` cho trang trả về hỏi lại |
| GET    | `/payments/sepay/done?order=&result=`   | Công khai: trang kết thúc, app bắt URL này để đóng WebView |

## Tín hiệu cho app (WebView)

- Trang trả về đọc trạng thái đơn từ DB. SePay báo `success` mà đơn còn `PENDING_PAYMENT` thì hỏi `status/:code` mỗi
  3 giây, tối đa 90 giây. Có trạng thái khác (hoặc hết giờ, hoặc `error`/`cancel`) thì báo app một lần:
  - `window.ReactNativeWebView.postMessage(JSON.stringify({type: 'PAYMENT_RESULT', order_code, result, status}))`,
    `status` là trạng thái đơn (`PAID`, `CANCELLED`, `REFUND_PENDING`, còn `PENDING_PAYMENT` khi hết giờ…).
  - rồi chuyển sang `/payments/sepay/done?order=…&result=…&status=…` (app không dùng `onMessage` thì bắt URL này).
- App coi tín hiệu là gợi ý hiển thị; muốn chắc thì gọi lại API đơn của fan. Tín hiệu có thể tới hai lần (cả
  `onMessage` lẫn URL done): xử lý một lần.

## Phụ thuộc

- `orders` (`OrdersService`). SDK `sepay-pg-node` (ký form). Env `SEPAY_*`, `PUBLIC_API_URL`.

## Luật nghiệp vụ chính

- Chỉ IPN đổi trạng thái tiền (trang success chỉ hiển thị). Nhận `ORDER_PAID` + `CAPTURED` + `APPROVED`, so tiền = `total`.
- Một transaction: ghi payment (trùng → bỏ qua, 200), khóa đơn, chờ → `PAID`, đã hủy → `REFUND_PENDING`.
- Sai secret 401; mã đơn lạ, lệch tiền: 200 (lỗi vĩnh viễn); lỗi DB: 500 để SePay gửi lại. Ghi log IPN không được
  (DB chết) cũng 500.
- Job mỗi phút: đơn quá 15 phút → hỏi SePay; đã thu → gia hạn chờ IPN; chưa → `CANCELLED` (SYSTEM) + trả kho; không
  hỏi được thì đợi, quá hạn 30 phút thì vẫn hủy.
