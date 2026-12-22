# API commerce (cửa hàng) — cho FE CMS và app mobile

> Làm **app / web của fan** (đăng ký, giỏ hàng, đặt đơn, thanh toán): xem [api-commerce-user.md](api-commerce-user.md), đi từ
> đầu tới cuối kèm response thật. File này là bản tham chiếu đầy đủ, gồm cả phần quản trị đơn của BTC.

Prefix: `/api/commerce` (qua gateway, ví dụ `https://api.aixstar.bond/api/commerce/...`). Body và response
**snake_case**, tiền là số nguyên **VND**, giờ là ISO 8601 UTC. Lỗi theo dạng Nest `{ statusCode, message, error }`,
`message` là mã lỗi (mục 7).

- Route `/public/...`: không cần token.
- Route `/me/...`: token **fan** (`POST /api/identity/auth/login`), header `Authorization: Bearer <access_token>`.
- Route `/admin/...`: token **admin** CMS, cần mã quyền (mục 6).

## 1. Luồng mua hàng trên app

```
xem sản phẩm ─► PUT giỏ ─► POST /me/orders (Idempotency-Key) ─► POST /me/orders/:code/checkout
   ─► WebView nạp `html` (tự POST sang SePay) ─► fan trả tiền ─► SePay đưa về /payments/sepay/return/success
   ─► app đóng WebView, gọi GET /me/orders/:code (status PAID khi IPN tới, thường vài giây)
```

- Đơn giữ hàng **15 phút** (`expires_at`). Quá hạn chưa trả thì tự hủy (`CANCELLED`, `cancelled_by: SYSTEM`) và trả
  hàng về kho. Trong 15 phút fan gọi lại `checkout` để trả lại.
- Trang `success` **không** có nghĩa đã trả: chỉ IPN của SePay đổi đơn sang `PAID`. App hiện "đang xác nhận" và hỏi
  lại `GET /me/orders/:code` vài lần.
- WebView nhận ra trang trả về bằng URL chứa `/payments/sepay/return/` (`success` | `error` | `cancel`).

## 2. Sản phẩm

**`GET /public/products?page=&limit=&search=&tag=`** → `{ items, total, page, limit }`, chỉ sản phẩm và biến thể đang bán:

```json
{
  "id": 1,
  "name": "Võ phục Jujitsu trắng",
  "description": "",
  "specs": [{ "label": "Chất liệu", "value": "Cotton" }],
  "image_url": null,
  "images": [],
  "default_price": 450000,
  "display_price": 520000,
  "option_label": "Size",
  "tag": "NEW",
  "total_sold": 3,
  "variants": [
    {
      "id": 1,
      "name": "S",
      "price": 450000,
      "display_price": null,
      "stock": 1,
      "in_stock": true,
      "is_active": true
    }
  ]
}
```

**`GET /public/products/:id`** → một sản phẩm (cộng 1 lượt xem); ngừng bán hoặc không có → `404 PRODUCT_NOT_FOUND`.

Admin:

| Route                               | Quyền                     | Ghi chú                                                                                         |
| ----------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /admin/products`               | `PRODUCTS_LIST`           | Thêm lọc `is_active`; response thêm `view_count`, `is_active`, `variants[].sold`, giờ tạo/sửa   |
| `GET /admin/products/:id`           | `PRODUCTS_DETAIL`         |                                                                                                 |
| `POST /admin/products`              | `PRODUCTS_CREATE`         | Body như trên + `variants: [{ name, price?, display_price?, stock }]` (≥ 1)                     |
| `PATCH /admin/products/:id`         | `PRODUCTS_UPDATE`         | Trường bất kỳ của sản phẩm, gồm `is_active` (ngừng bán)                                         |
| `DELETE /admin/products/:id`        | `PRODUCTS_DELETE`         | 204; đã bán → `409 PRODUCT_HAS_SALES`                                                           |
| `POST /admin/products/:id/variants` | `PRODUCT_VARIANTS_CREATE` | `{ name, price?, display_price?, stock }` → sản phẩm                                            |
| `PATCH /admin/variants/:id`         | `PRODUCT_VARIANTS_UPDATE` | `{ name?, price?, display_price?, stock?, is_active? }` → sản phẩm; `stock` là số mới (đặt lại) |
| `DELETE /admin/variants/:id`        | `PRODUCT_VARIANTS_DELETE` | → sản phẩm; đã bán → `409 VARIANT_SOLD`                                                         |

`price` không gửi thì lấy `default_price`. Tên biến thể không trùng trong sản phẩm (không phân biệt hoa thường).

## 3. Giỏ hàng (fan)

| Route                           | Body           | Trả          |
| ------------------------------- | -------------- | ------------ |
| `GET /me/cart`                  |                | Giỏ          |
| `PUT /me/cart/items/:variantId` | `{ quantity }` | Giỏ (0 = bỏ) |
| `DELETE /me/cart`               |                | 204          |

```json
{
  "items": [
    {
      "variant_id": 1,
      "product_id": 1,
      "product_name": "Võ phục Jujitsu trắng",
      "variant_name": "S",
      "image_url": null,
      "price": 450000,
      "stock": 1,
      "quantity": 2,
      "line_total": 0,
      "available": false
    }
  ],
  "items_total": 0,
  "shipping_fee": 0,
  "total": 0
}
```

`available: false` = ngừng bán / đã xóa / thiếu hàng: không tính tiền, đặt đơn sẽ bị từ chối. Thêm quá tồn kho →
`409 OUT_OF_STOCK`; tối đa 50 món, 99 cái mỗi món.

Giỏ lưu trong Redis (`redis-commerce`), hết hạn sau 30 ngày không đụng tới. Redis này không ghi xuống đĩa nên **giỏ có
thể mất khi VPS khởi động lại**: app nên coi giỏ là tạm và đồng bộ lại từ `GET /me/cart` mỗi lần mở.

## 4. Đơn hàng (fan)

**`POST /me/orders`** — header **`Idempotency-Key: <uuid>`** (bắt buộc; bấm lại / mạng gửi lại cùng khóa thì trả đúng
đơn cũ, không tạo đơn thứ hai):

```json
{
  "variant_ids": [1, 2],
  "delivery_info": {
    "full_name": "Nguyễn Văn A",
    "phone": "0912345678",
    "address": "12 Lý Thường Kiệt, Hà Nội",
    "note": ""
  }
}
```

`variant_ids` không gửi = đặt cả giỏ. Món đã đặt bị bỏ khỏi giỏ. Phí giao hiện miễn phí (`shipping_fee` = 0, hằng `SHIPPING_FEE_VND`). Response (201):

```json
{
  "code": "DH261208VRJPAJZJ",
  "status": "PENDING_PAYMENT",
  "items": [
    {
      "variant_id": 1,
      "product_name": "Võ phục…",
      "variant_name": "S",
      "unit_price": 450000,
      "quantity": 2,
      "line_total": 900000
    }
  ],
  "items_total": 1370000,
  "shipping_fee": 0,
  "total": 1370000,
  "delivery_info": {
    "full_name": "…",
    "phone": "…",
    "address": "…",
    "note": ""
  },
  "expires_at": "2026-12-08T09:15:00.000Z",
  "paid_at": null,
  "shipped_at": null,
  "shipping_note": null,
  "delivered_at": null,
  "completed_at": null,
  "cancelled_at": null,
  "cancel_reason": null,
  "refunded_at": null,
  "created_at": "2026-12-08T09:00:00.000Z"
}
```

| Route                            | Việc                                                 |
| -------------------------------- | ---------------------------------------------------- |
| `GET /me/orders?page=&limit=`    | Đơn của fan, mới nhất trước                          |
| `GET /me/orders/:code`           | Một đơn (đơn người khác → 404)                       |
| `POST /me/orders/:code/checkout` | `{ action_url, fields, html }` — form SePay đã ký    |
| `POST /me/orders/:code/cancel`   | `{ note? }`; chỉ khi `PENDING_PAYMENT` (hàng về kho) |
| `POST /me/orders/:code/complete` | Xác nhận đã nhận hàng (`DELIVERED` → `COMPLETED`)    |

`checkout`: WebView `loadHtml(html)` là xong (trang tự POST sang SePay). Hoặc tự dựng form POST tới `action_url` với
đúng các `fields` theo **đúng thứ tự** (chữ ký phụ thuộc thứ tự). Đơn không chờ thanh toán → `409 ORDER_STATUS_INVALID`,
quá hạn → `409 ORDER_PAYMENT_EXPIRED`.

## 5. Trạng thái đơn

| Trạng thái        | Nghĩa                                       | Đổi bởi                                  |
| ----------------- | ------------------------------------------- | ---------------------------------------- |
| `PENDING_PAYMENT` | Chờ thanh toán (giữ hàng 15 phút)           | Fan đặt                                  |
| `PAID`            | Đã thanh toán                               | IPN SePay                                |
| `APPROVED`        | BTC đã duyệt                                | Admin `approve`                          |
| `SHIPPING`        | Đang giao (`shipping_note` = mã vận đơn)    | Admin `ship`                             |
| `DELIVERED`       | Đã giao                                     | Admin `deliver`                          |
| `COMPLETED`       | Hoàn tất                                    | Fan `complete` hoặc admin `complete`     |
| `CANCELLED`       | Đã hủy khi chưa trả (hàng về kho)           | Fan, admin, hệ thống (hết hạn)           |
| `REFUND_PENDING`  | Đã trả tiền nhưng đơn bị hủy / tiền về muộn | Admin hủy đơn đã trả; IPN tới đơn đã hủy |
| `REFUNDED`        | BTC đã chuyển khoản hoàn                    | Admin `refund`                           |

## 6. Đơn hàng (admin)

| Route                                            | Quyền             | Body                        | Từ → sang                                                             |
| ------------------------------------------------ | ----------------- | --------------------------- | --------------------------------------------------------------------- |
| `GET /admin/orders?page=&limit=&status=&search=` | `ORDERS_LIST`     |                             | `search` khớp mã đơn, tên, SĐT người nhận                             |
| `GET /admin/orders/:code`                        | `ORDERS_DETAIL`   |                             |                                                                       |
| `POST /admin/orders/:code/approve`               | `ORDERS_APPROVE`  |                             | `PAID` → `APPROVED`                                                   |
| `POST /admin/orders/:code/ship`                  | `ORDERS_SHIP`     | `{ note? }` mã vận đơn      | `APPROVED` → `SHIPPING`                                               |
| `POST /admin/orders/:code/deliver`               | `ORDERS_DELIVER`  |                             | `SHIPPING` → `DELIVERED`                                              |
| `POST /admin/orders/:code/complete`              | `ORDERS_COMPLETE` |                             | `DELIVERED` → `COMPLETED`                                             |
| `POST /admin/orders/:code/cancel`                | `ORDERS_CANCEL`   | `{ note }` lý do (bắt buộc) | `PENDING_PAYMENT` → `CANCELLED`; `PAID`/`APPROVED` → `REFUND_PENDING` |
| `POST /admin/orders/:code/refund`                | `ORDERS_REFUND`   | `{ note }` mã CK (bắt buộc) | `REFUND_PENDING` → `REFUNDED`                                         |

Response admin = response fan + `user_id`, `approved_at`, `cancelled_by` (`USER`/`ADMIN`/`SYSTEM`), `refund_note`,
`updated_at`. Sai bước → `409 ORDER_STATUS_INVALID`.

## 7. Mã lỗi

| Mã                                                          | HTTP | Khi nào                                                       |
| ----------------------------------------------------------- | ---- | ------------------------------------------------------------- |
| `INVALID_ID`                                                | 400  | Id trên đường dẫn không phải số nguyên dương                  |
| `EMPTY_UPDATE`                                              | 400  | PATCH không có trường nào                                     |
| `VARIANT_NAME_DUPLICATE`                                    | 400  | Tạo sản phẩm có 2 biến thể trùng tên                          |
| `CART_FULL`                                                 | 400  | Giỏ đã 50 món                                                 |
| `CART_EMPTY`                                                | 400  | Đặt đơn khi giỏ trống (hoặc `variant_ids` không có trong giỏ) |
| `IDEMPOTENCY_KEY_REQUIRED`                                  | 400  | Thiếu / sai header `Idempotency-Key` (8–64 ký tự)             |
| `CANCEL_REASON_REQUIRED`                                    | 400  | Admin hủy không ghi lý do                                     |
| `REFUND_NOTE_REQUIRED`                                      | 400  | Xác nhận hoàn tiền không ghi mã giao dịch                     |
| `PRODUCT_NOT_FOUND`, `VARIANT_NOT_FOUND`, `ORDER_NOT_FOUND` | 404  |                                                               |
| `VARIANT_NAME_EXISTS`                                       | 409  | Tên biến thể trùng biến thể đang có                           |
| `VARIANT_SOLD`                                              | 409  | Xóa biến thể đã bán                                           |
| `PRODUCT_HAS_SALES`                                         | 409  | Xóa sản phẩm đã bán                                           |
| `VARIANT_NOT_FOR_SALE`                                      | 409  | Biến thể / sản phẩm ngừng bán                                 |
| `OUT_OF_STOCK`                                              | 409  | Không đủ hàng                                                 |
| `ORDER_STATUS_INVALID`                                      | 409  | Thao tác không hợp với trạng thái đơn                         |
| `ORDER_PAYMENT_EXPIRED`                                     | 409  | Mở thanh toán khi đơn đã quá hạn                              |

## 8. Bán vé

Đặt vé giữ chỗ **15 phút**, trả qua SePay bằng cùng luồng WebView như mục 1 (mã đơn vé bắt đầu bằng `VE`, đơn hàng bằng
`DH`). Vé chỉ dùng được khi đơn `PAID`.

### 8.1 Fan

| Route                                   | Token | Ghi chú                                                                                  |
| --------------------------------------- | ----- | ---------------------------------------------------------------------------------------- |
| `GET /public/ticket-sessions`           | không | Buổi đang bán, chưa bắt đầu: khu, giá, chỗ còn, `taken_seats`                            |
| `POST /me/ticket-orders`                | fan   | Header `Idempotency-Key`. Body `{ zone_id, seats: ["A1"] }` hoặc `{ zone_id, quantity }` |
| `GET /me/ticket-orders?page=&limit=`    | fan   | Mới nhất trước                                                                           |
| `GET /me/ticket-orders/:code`           | fan   | Hỏi lại sau khi trả tiền                                                                 |
| `POST /me/ticket-orders/:code/cancel`   | fan   | Chỉ khi `PENDING_PAYMENT`, nhả chỗ ngay                                                  |
| `POST /me/ticket-orders/:code/checkout` | fan   | `{ action_url, fields, html }` như đơn hàng                                              |

- `rows` rỗng là khu ghế tự do: gửi `quantity` (tối đa 6). Có `rows` thì gửi `seats` (tối đa 4), mỗi hàng `seats_per_row` ghế.
- Phí dịch vụ `service_fee` tính trên mỗi vé. Server tự tính tiền, không nhận giá từ app.
- `tickets[].code` là nội dung QR, `null` cho tới khi đơn `PAID`. Mỗi fan chỉ có một đơn chờ thanh toán.
- Trạng thái: `PENDING_PAYMENT` → `PAID`; hủy hoặc hết hạn → `CANCELLED`; đã trả mà bị hủy, hoặc tiền về muộn →
  `REFUND_PENDING` → `REFUNDED`.

### 8.2 Admin

| Route                                    | Quyền                    | Body                                           |
| ---------------------------------------- | ------------------------ | ---------------------------------------------- |
| `GET /admin/ticket-sessions`             | `TICKET_SESSIONS_LIST`   |                                                |
| `POST /admin/ticket-sessions`            | `TICKET_SESSIONS_CREATE` | Buổi kèm `zones` (`seat_rows` hoặc `capacity`) |
| `PATCH /admin/ticket-sessions/:id`       | `TICKET_SESSIONS_UPDATE` | `{ is_on_sale }`                               |
| `GET /admin/ticket-orders`               | `TICKET_ORDERS_LIST`     | Không trả mã vé                                |
| `POST /admin/ticket-orders/:code/cancel` | `TICKET_ORDERS_CANCEL`   | `{ note }`; đơn đã trả → `REFUND_PENDING`      |
| `POST /admin/ticket-orders/:code/refund` | `TICKET_ORDERS_REFUND`   | `{ note }` mã chuyển khoản                     |
| `POST /admin/tickets/check-in`           | `TICKETS_CHECK_IN`       | `{ session_id, code }`; mỗi vé vào cửa một lần |

Mở bán dữ liệu demo: `node scripts/commerce-demo-tickets.mjs`.

### 8.3 Mã lỗi

| Mã                                                                      | HTTP | Khi nào                                       |
| ----------------------------------------------------------------------- | ---- | --------------------------------------------- |
| `TICKET_SELECTION_INVALID`                                              | 400  | Ghế không có trong khu, trùng, hoặc quá số vé |
| `TICKET_SESSION_TIME_INVALID`, `TICKET_ZONE_CAPACITY_INVALID`           | 400  | Admin tạo buổi sai giờ hoặc sai sức chứa      |
| `TICKET_ZONE_NOT_FOUND`, `TICKET_SESSION_NOT_FOUND`, `TICKET_NOT_FOUND` | 404  |                                               |
| `SEAT_TAKEN`                                                            | 409  | Ghế vừa có người giữ                          |
| `TICKET_SOLD_OUT`                                                       | 409  | Không đủ chỗ                                  |
| `TICKET_NOT_ON_SALE`                                                    | 409  | Buổi ngừng bán hoặc đã bắt đầu                |
| `TICKET_ORDER_PENDING`                                                  | 409  | Fan còn một đơn vé chờ thanh toán             |
| `TICKET_NOT_PAID`, `TICKET_WRONG_SESSION`, `TICKET_ALREADY_USED`        | 409  | Soát vé bị từ chối                            |

## 9. SePay (cho người cấu hình)

- Đăng ký cổng thanh toán: `https://my.sepay.vn/register?onboarding=payment-gateway` → chọn **Sandbox** → lấy
  **MERCHANT ID** và **SECRET KEY** (`spsk_test_…`, chỉ hiện một lần) → điền `SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY`.
- **IPN**: my.sepay.vn → Cổng thanh toán → Cấu hình → IPN: URL `<gateway công khai>/api/commerce/payments/sepay/ipn`,
  kiểu xác thực `SECRET_KEY`, secret = `SEPAY_IPN_SECRET`. SePay không gọi được `localhost`: máy dev dùng tunnel
  (`cloudflared tunnel --url http://localhost:3100`) rồi dán URL tunnel.
- IPN chỉ được ghi nhận khi `notification_type = ORDER_PAID`, `order.order_status = CAPTURED`,
  `transaction.transaction_status = APPROVED` và số tiền đúng bằng `total`. Gửi lại cùng `transaction.id` không ghi hai lần.
