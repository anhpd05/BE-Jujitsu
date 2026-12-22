# Tickets

Bán vé theo buổi thi đấu: admin mở bán, fan giữ chỗ 15 phút, trả qua SePay, nhận mã QR, nhân viên soát vé ở cổng.

## Dữ liệu sở hữu

- `ticket_sessions` → `ticket_zones` (VIP, A, B, C; `seat_rows` = 0 là ghế tự do) → `ticket_orders` (`VE` + yymmdd + 8
  ký tự) → `tickets` (một dòng mỗi chỗ, `code` là nội dung QR).

## API (prefix `/api/commerce`)

| Method    | Path                                                                 | Ai gọi              |
| --------- | -------------------------------------------------------------------- | ------------------- |
| GET       | `/public/ticket-sessions`                                            | Công khai           |
| POST, GET | `/me/ticket-orders`, `/me/ticket-orders/:code[/cancel]`              | Fan                 |
| GET, POST | `/admin/ticket-sessions`, PATCH `/admin/ticket-sessions/:id`         | `TICKET_SESSIONS_*` |
| GET, POST | `/admin/ticket-orders`, `/admin/ticket-orders/:code/{cancel,refund}` | `TICKET_ORDERS_*`   |
| POST      | `/admin/tickets/check-in`                                            | `TICKETS_CHECK_IN`  |

Mở thanh toán `/me/ticket-orders/:code/checkout`, IPN, job hết hạn nằm ở `payments`.

## Luật nghiệp vụ chính

- Giữ chỗ = một transaction: ghi đơn → `UPDATE available >= n` (khóa khu) → kiểm ghế → ghi vé. Khóa luôn theo thứ tự
  đơn → khu. `uq_tickets_zone_seat` là chốt chặn cuối chống bán trùng ghế.
- Mỗi fan chỉ có một đơn chờ thanh toán (`uq_ticket_orders_user_pending`).
- `PENDING_PAYMENT` → `PAID` (chỉ IPN / job đối soát). Hủy, hết hạn → nhả ghế; đã trả mà hủy → `REFUND_PENDING` →
  `REFUNDED`. Mã vé chỉ trả cho chủ đơn khi `PAID`, không trả cho admin.
- Test khóa và tranh ghế: đặt `COMMERCE_TEST_DATABASE_URL` (tên DB kết thúc `_test`) rồi `nx test commerce`.
