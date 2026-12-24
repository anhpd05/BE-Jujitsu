# Ghép API mua hàng phía người dùng (fan) — từ đăng ký tới đặt được hàng

Dành cho người làm **app mobile / web của fan**. Đi từ đầu tới cuối: tài khoản → xem sản phẩm → giỏ hàng → đặt đơn →
thanh toán SePay → theo dõi đơn. Mọi ví dụ dưới đây là **response thật** chạy trên BE (giá trị rút gọn chỗ dài).
Phần quản trị đơn của BTC xem [api-commerce.md](api-commerce.md).

## 0. Quy ước chung

| Mục           | Giá trị                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gốc URL       | `https://api.aixstar.bond` (máy dev: `http://localhost:3100`). Mọi đường dẫn bắt đầu bằng `/api/...`                           |
| Định dạng     | JSON, tên trường **snake_case**, tiền là số nguyên **VND**, giờ là ISO 8601 **UTC** (`...Z`)                                   |
| Xác thực      | Header `Authorization: Bearer <access_token>` cho mọi route `/me/...`; route `/public/...` không cần                           |
| Lỗi           | `{ "message": "<MÃ_LỖI>", "error": "...", "statusCode": 409 }`; app đổi `message` sang câu tiếng Việt (mục 9)                  |
| Lỗi nhập liệu | `message` là **mảng câu** khi dữ liệu gửi lên sai dạng, ví dụ `["delivery_info.phone không đúng dạng số điện thoại Việt Nam"]` |

Sơ đồ cả luồng:

```
đăng ký / đăng nhập ─► xem sản phẩm ─► thêm giỏ ─► đặt đơn ─► checkout ─► WebView SePay ─► hỏi lại đơn ─► (nhận hàng)
   (1)                    (2)            (3)         (4)        (5)           (6)              (7)          (8)
```

## 1. Tài khoản fan

Tài khoản do **identity** quản lý, dùng chung cho mọi tính năng của app.

### 1.1 Đăng ký — `POST /api/identity/auth/register` (không cần token)

```json
{
  "email": "fan@gmail.com",
  "password": "12345678",
  "full_name": "Nguyễn Văn A",
  "phone": "0912345678"
}
```

`password` ≥ 8 ký tự; `phone` không bắt buộc (8–15 chữ số, có thể có `+` đầu). Trả `201`:

```json
{
  "id": "us_5004befa8a9f6ff972c53ce3c96fe99c",
  "email": "fan@gmail.com",
  "full_name": "Nguyễn Văn A",
  "phone": "0912345678"
}
```

Email đã có → `409 EMAIL_EXISTS`.

### 1.2 Đăng nhập — `POST /api/identity/auth/login` (không cần token)

```json
{ "email": "fan@gmail.com", "password": "12345678" }
```

Trả `200`:

```json
{
  "access_token": "eyJhbGciOiJSUzI1NiIsImtp…",
  "token_type": "Bearer",
  "expires_in": 900,
  "refresh_token": "ses_a7465d2b…",
  "refresh_expires_at": 1797336688158
}
```

- `access_token` sống **15 phút** (`expires_in` = 900 giây). Gắn vào header mọi lời gọi `/me/...`.
- `refresh_token` sống **7 ngày** kể từ lúc đăng nhập (`refresh_expires_at` là mili-giây epoch). **Cất an toàn** (Keychain /
  Keystore), không để trong log.
- Sai email hoặc mật khẩu → `401 INVALID_CREDENTIALS` (cố ý không nói sai cái nào). Sai nhiều lần liên tiếp → `429` kèm
  header `Retry-After` (khóa tạm 10 phút).

### 1.3 Làm mới token — `POST /api/identity/auth/refresh`

Gọi khi `access_token` hết hạn hoặc nhận `401` từ một route `/me/...`:

```json
{ "refresh_token": "ses_a7465d2b…" }
```

Trả `200` cùng dạng như đăng nhập, **gồm cả `refresh_token` mới: luôn thay bản cũ bằng bản mới nhất**. `401` →
refresh token sai / hết hạn / tài khoản bị khóa: đưa người dùng về màn đăng nhập.

Cách xử lý 401 gợi ý: bắt `401` → gọi `refresh` một lần → gửi lại đúng request vừa lỗi → vẫn `401` thì đăng xuất.

### 1.4 Hồ sơ và đăng xuất

- `GET /api/identity/me` → `{ id, email, full_name, phone, avatar_url, status }` (dùng điền sẵn form giao hàng);
  `avatar_url` là `null` khi chưa có ảnh.
- `PATCH /api/identity/me` với một hoặc nhiều trường `full_name`, `phone`, `avatar_url` → hồ sơ mới. `avatar_url: null` là
  xóa ảnh. Không gửi trường nào → `400 EMPTY_UPDATE`.
- Đổi ảnh đại diện (BE không nhận file):
  1. `POST /api/identity/me/avatar/signature` (không cần body) → `upload_url`, `api_key`, `allowed_formats`, `folder`,
     `overwrite`, `public_id`, `timestamp`, `signature`, `max_bytes`. BE chưa cấu hình Cloudinary →
     `503 UPLOAD_NOT_CONFIGURED`.
  2. `POST` multipart tới `upload_url`: `file` + mọi trường trên trừ `upload_url`, `max_bytes`. **Không gửi access token
     sang Cloudinary.** Nhận `secure_url`.
  3. `PATCH /api/identity/me` với `{ "avatar_url": "<secure_url>" }`. Link không phải ảnh vừa tải của chính fan →
     `400 INVALID_AVATAR_URL`.
- `POST /api/identity/auth/logout` (có token) → `204`, kết thúc phiên hiện tại; xóa token ở máy.

## 2. Xem sản phẩm (không cần đăng nhập)

### 2.1 Danh sách — `GET /api/commerce/public/products`

Query tùy chọn: `page` (mặc định 1), `limit` (1–100, mặc định 20), `search` (tìm theo tên), `tag` (`HOT` | `POPULAR` | `NEW`).
Chỉ có sản phẩm và biến thể **đang bán**, sắp theo mới cập nhật.

```json
{
  "items": [
    {
      "id": 5,
      "name": "Võ phục Jujitsu trắng",
      "description": "Cotton dày, form rộng.",
      "specs": [{ "label": "Chất liệu", "value": "Cotton 100%" }],
      "image_url": null,
      "images": [],
      "default_price": 450000,
      "display_price": 520000,
      "option_label": "Size",
      "tag": "HOT",
      "total_sold": 0,
      "variants": [
        {
          "id": 9,
          "name": "S",
          "price": 450000,
          "display_price": null,
          "stock": 10,
          "in_stock": true,
          "is_active": true
        },
        {
          "id": 11,
          "name": "L",
          "price": 470000,
          "display_price": null,
          "stock": 5,
          "in_stock": true,
          "is_active": true
        }
      ]
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 20
}
```

### 2.2 Chi tiết — `GET /api/commerce/public/products/:id`

Cùng dạng một phần tử `items` ở trên. Sản phẩm ngừng bán hoặc không có → `404 PRODUCT_NOT_FOUND`.

**Cách hiển thị:**

- Thứ fan **mua** là **biến thể** (`variants[]`, nhãn nhóm lấy từ `option_label`: "Size", "Màu"…). **Luôn dùng `variants[].id`**
  khi thêm giỏ, không dùng `id` của sản phẩm.
- Giá bán là `variants[].price`. `display_price` (sản phẩm) là **giá gạch ngang** để hiện "520.000đ" gạch ngang cạnh giá
  thật; `null` = không giảm giá.
- `in_stock: false` (hoặc `stock: 0`) → làm mờ biến thể và không cho chọn.
- `image_url` / `images` là đường dẫn ảnh (có thể `null`).

## 3. Giỏ hàng (cần token)

Giỏ lưu trên server theo tài khoản (Redis), hết hạn **30 ngày** không đụng tới. Mọi route trả **toàn bộ giỏ** sau khi đổi,
nên app chỉ cần vẽ lại từ response.

| Route                                        | Body                | Việc                                            |
| -------------------------------------------- | ------------------- | ----------------------------------------------- |
| `GET /api/commerce/me/cart`                  |                     | Xem giỏ                                         |
| `PUT /api/commerce/me/cart/items/:variantId` | `{ "quantity": 2 }` | **Đặt** số lượng (không cộng dồn); `0` = bỏ món |
| `DELETE /api/commerce/me/cart`               |                     | Bỏ hết, `204`                                   |

`PUT` ví dụ (`variantId` = 9, `quantity` = 2) → `200`:

```json
{
  "items": [
    {
      "variant_id": 9,
      "product_id": 5,
      "product_name": "Võ phục Jujitsu trắng",
      "variant_name": "S",
      "image_url": null,
      "price": 450000,
      "stock": 10,
      "quantity": 2,
      "line_total": 900000,
      "available": true
    }
  ],
  "items_total": 900000,
  "shipping_fee": 30000,
  "total": 930000
}
```

- `quantity` là số **mới** của món đó (muốn "thêm 1 cái" thì app tự lấy số hiện có + 1). Tối đa 99 cái mỗi món, 50 món.
- `shipping_fee` cố định **30.000đ**, chỉ tính khi có hàng; `total` = `items_total` + `shipping_fee`.
- **`available: false`** = món đó không còn mua được (ngừng bán / hết hàng / thiếu so với số lượng trong giỏ): hiện mờ, kèm
  nút xóa; **không tính vào tiền** và đặt đơn sẽ bị từ chối cho tới khi bỏ món đó.
- Thêm vượt tồn kho → `409 OUT_OF_STOCK` (giỏ không đổi). Giỏ đã 50 món → `400 CART_FULL`.

> Giỏ không giữ hàng: kho chỉ bị trừ ở bước đặt đơn (mục 4). Hai người cùng bỏ một món vào giỏ thì ai đặt trước người đó được.

## 4. Đặt đơn — `POST /api/commerce/me/orders`

**Bắt buộc header `Idempotency-Key`**: một chuỗi duy nhất mỗi **lần bấm "Đặt hàng"** (UUID v4, 8–64 ký tự chữ, số, `-`, `_`).
Mạng chập chờn app gửi lại **cùng khóa** thì BE trả đúng đơn cũ, không tạo đơn thứ hai. Tạo khóa mới khi người dùng chủ
động đặt lần mới.

```
POST /api/commerce/me/orders
Authorization: Bearer <access_token>
Idempotency-Key: 3f1c0a4e-6a52-4a38-9a1d-6a1f0c2d9b11
```

```json
{
  "variant_ids": [9, 10],
  "delivery_info": {
    "full_name": "Nguyễn Văn A",
    "phone": "0912345678",
    "address": "12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội",
    "note": "Giao giờ hành chính"
  }
}
```

- `variant_ids` **không bắt buộc**: bỏ qua = đặt **cả giỏ**; gửi = chỉ đặt các món đó (món còn lại giữ nguyên trong giỏ).
- `phone` phải là số Việt Nam (`0` hoặc `+84` rồi 9–10 chữ số). `note` không bắt buộc.

Trả `201` — đơn đang **chờ thanh toán**, hàng đã được giữ:

```json
{
  "code": "DH261208NWUU2WS7",
  "status": "PENDING_PAYMENT",
  "items": [
    {
      "variant_id": 9,
      "product_name": "Võ phục Jujitsu trắng",
      "variant_name": "S",
      "unit_price": 450000,
      "quantity": 2,
      "line_total": 900000
    }
  ],
  "items_total": 1350000,
  "shipping_fee": 30000,
  "total": 1380000,
  "delivery_info": {
    "full_name": "Nguyễn Văn A",
    "phone": "0912345678",
    "address": "12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội",
    "note": "Giao giờ hành chính"
  },
  "expires_at": "2026-12-08T12:26:26.183Z",
  "paid_at": null,
  "shipped_at": null,
  "shipping_note": null,
  "delivered_at": null,
  "completed_at": null,
  "cancelled_at": null,
  "cancel_reason": null,
  "refunded_at": null,
  "created_at": "2026-12-08T12:11:32.649Z"
}
```

- **`code`** là mã đơn hiện cho khách (cũng là mã thanh toán).
- **`expires_at`** = hạn thanh toán, **15 phút** sau khi đặt. Hiện đồng hồ đếm ngược. Quá hạn mà chưa trả thì đơn tự hủy và hàng
  về kho.
- Món đã đặt tự bị bỏ khỏi giỏ sau khi đơn tạo xong.

Lỗi hay gặp: `400 CART_EMPTY` (giỏ trống / `variant_ids` không có trong giỏ), `400 IDEMPOTENCY_KEY_REQUIRED`,
`409 OUT_OF_STOCK` (có món vừa hết hàng: tải lại giỏ), `409 VARIANT_NOT_FOR_SALE` (có món vừa ngừng bán: bỏ món đó khỏi giỏ).
Khi đặt lỗi **giỏ và kho không đổi**, an toàn để người dùng thử lại.

## 5. Mở trang thanh toán — `POST /api/commerce/me/orders/:code/checkout`

Không cần body. Chỉ gọi được khi đơn đang `PENDING_PAYMENT` và chưa quá hạn.

```json
{
  "action_url": "https://pay-sandbox.sepay.vn/v1/checkout/init",
  "fields": {
    "merchant": "…",
    "currency": "VND",
    "order_amount": "1380000",
    "operation": "PURCHASE",
    "order_description": "Thanh toan don hang DH261208NWUU2WS7",
    "order_invoice_number": "DH261208NWUU2WS7",
    "customer_id": "us_5004…",
    "success_url": "https://api.aixstar.bond/api/commerce/payments/sepay/return/success?order=DH261208NWUU2WS7",
    "error_url": "https://api.aixstar.bond/api/commerce/payments/sepay/return/error?order=DH261208NWUU2WS7",
    "cancel_url": "https://api.aixstar.bond/api/commerce/payments/sepay/return/cancel?order=DH261208NWUU2WS7",
    "signature": "p3DKTKkveI8iD3uY…"
  },
  "html": "<!DOCTYPE html>…<form method=\"POST\" action=\"…\">…</form><script>…submit()</script>…"
}
```

Có hai cách dùng, chọn **một**:

- **Cách 1 (khuyên dùng): nạp `html` vào WebView.** Trang tự gửi form sang SePay. Flutter: `controller.loadHtmlString(html)`;
  React Native: `<WebView source={{ html }} />`; Android: `loadDataWithBaseURL`.
- **Cách 2: tự dựng form POST** tới `action_url` với đúng các `fields` theo **đúng thứ tự trên** (chữ ký phụ thuộc thứ tự,
  đừng thêm, sửa, sắp lại trường nào).

Khách chọn thẻ / QR ngân hàng trên trang SePay và trả tiền ở đó. Xong, SePay chuyển WebView tới một trong 3 địa chỉ (đều là
trang HTML nhỏ của BE):

| URL kết thúc bằng                       | Nghĩa                                                |
| --------------------------------------- | ---------------------------------------------------- |
| `/payments/sepay/return/success?order=` | SePay đã nhận thanh toán (**chưa chắc đã ghi nhận**) |
| `/payments/sepay/return/error?order=`   | Giao dịch lỗi                                        |
| `/payments/sepay/return/cancel?order=`  | Khách bấm hủy trên trang SePay                       |

**App cần bắt điều hướng của WebView**: URL chứa `/payments/sepay/return/` thì **đóng WebView** rồi sang bước 6.

## 6. Hỏi lại trạng thái đơn — quan trọng nhất

> **Trang `success` không có nghĩa đơn đã thanh toán.** Tiền chỉ được ghi nhận khi SePay gọi ngầm về BE (IPN), thường mất vài
> giây. Vì vậy sau khi đóng WebView, app phải **hỏi lại** `GET /api/commerce/me/orders/:code` cho tới khi `status` đổi.

Gợi ý: hỏi mỗi 2 giây, tối đa khoảng 30 giây; trong lúc chờ hiện "Đang xác nhận thanh toán…".

```json
{
  "code": "DH261208NWUU2WS7",
  "status": "PAID",
  "total": 1380000,
  "paid_at": "2026-12-08T12:13:40.000Z",
  "…": "…"
}
```

| `status` sau khi hỏi  | Việc app làm                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAID`                | Hiện "Thanh toán thành công" → màn chi tiết đơn                                                                                                                                                            |
| vẫn `PENDING_PAYMENT` | Hết 30 giây mà chưa đổi: báo "Chưa nhận được thanh toán", cho **Thanh toán lại** (gọi lại `checkout`) nếu còn hạn, hoặc xem đơn sau. Tiền đã trừ mà đơn chưa lên `PAID` thì BE vẫn tự cập nhật khi IPN tới |
| `CANCELLED`           | Đơn đã hủy / hết hạn: hiện lý do `cancel_reason`, cho đặt lại                                                                                                                                              |

Quá `expires_at` mà chưa trả thì `checkout` trả `409 ORDER_PAYMENT_EXPIRED` và đơn sẽ tự hủy: cho khách đặt lại từ giỏ.

## 7. Theo dõi đơn sau khi mua

- **Danh sách:** `GET /api/commerce/me/orders?page=&limit=` → `{ items, total, page, limit }`, đơn mới nhất trước.
- **Chi tiết:** `GET /api/commerce/me/orders/:code` (đơn của người khác → `404 ORDER_NOT_FOUND`).

Các trạng thái và cách hiển thị:

| `status`          | Hiện cho khách                           | Khách làm được gì                        |
| ----------------- | ---------------------------------------- | ---------------------------------------- |
| `PENDING_PAYMENT` | Chờ thanh toán (đếm ngược)               | **Thanh toán** (`checkout`), **Hủy đơn** |
| `PAID`            | Đã thanh toán, chờ duyệt                 | — (muốn hủy phải liên hệ BTC)            |
| `APPROVED`        | Đã duyệt, đang chuẩn bị                  | —                                        |
| `SHIPPING`        | Đang giao (`shipping_note` = mã vận đơn) | —                                        |
| `DELIVERED`       | Đã giao                                  | **Đã nhận hàng** (`complete`)            |
| `COMPLETED`       | Hoàn tất                                 | —                                        |
| `CANCELLED`       | Đã hủy (`cancel_reason`)                 | Mua lại                                  |
| `REFUND_PENDING`  | Đã hủy, chờ hoàn tiền                    | — (BTC chuyển khoản hoàn)                |
| `REFUNDED`        | Đã hoàn tiền                             | —                                        |

### 7.1 Hủy đơn chưa thanh toán — `POST /api/commerce/me/orders/:code/cancel`

Body tùy chọn `{ "note": "Đổi ý" }`. Chỉ hủy được khi `PENDING_PAYMENT` (hàng về kho ngay). Trả đơn với
`status: "CANCELLED"`. Đơn đã trả tiền → `409 ORDER_STATUS_INVALID` (khách liên hệ BTC).

### 7.2 Xác nhận đã nhận hàng — `POST /api/commerce/me/orders/:code/complete`

Không body. Chỉ khi `DELIVERED` → `COMPLETED`. Khách không bấm thì BTC có thể hoàn tất thay.

## 8. Mã giờ và tiền

- Mọi `*_at` là UTC (`...Z`): **đổi sang múi giờ máy** khi hiện. `expires_at` dùng để đếm ngược.
- Tiền hiện kiểu `1.380.000đ` (dấu chấm ngăn nghìn, hậu tố `đ`).

## 9. Bảng mã lỗi (đổi sang câu tiếng Việt)

| Mã (`message`)             | HTTP | Gợi ý câu hiện cho khách                                              |
| -------------------------- | ---- | --------------------------------------------------------------------- |
| `INVALID_CREDENTIALS`      | 401  | Sai email hoặc mật khẩu.                                              |
| `EMAIL_EXISTS`             | 409  | Email này đã được đăng ký.                                            |
| `UNAUTHORIZED`             | 401  | Phiên đăng nhập hết hạn → thử `refresh`, không được thì đăng nhập lại |
| `CART_FULL`                | 400  | Giỏ hàng đã đầy (tối đa 50 món).                                      |
| `CART_EMPTY`               | 400  | Giỏ hàng trống.                                                       |
| `IDEMPOTENCY_KEY_REQUIRED` | 400  | (lỗi lập trình: quên header `Idempotency-Key`)                        |
| `VARIANT_NOT_FOUND`        | 404  | Sản phẩm không còn tồn tại.                                           |
| `VARIANT_NOT_FOR_SALE`     | 409  | Sản phẩm đang ngừng bán — bỏ khỏi giỏ để tiếp tục.                    |
| `OUT_OF_STOCK`             | 409  | Không đủ hàng trong kho. Tải lại giỏ để xem số lượng còn.             |
| `ORDER_NOT_FOUND`          | 404  | Không tìm thấy đơn hàng.                                              |
| `ORDER_STATUS_INVALID`     | 409  | Đơn đã đổi trạng thái, không làm được thao tác này. Tải lại đơn.      |
| `ORDER_PAYMENT_EXPIRED`    | 409  | Đơn đã quá hạn thanh toán. Vui lòng đặt lại.                          |
| `AUTH_UNAVAILABLE`         | 503  | Hệ thống đăng nhập tạm thời không sẵn sàng, thử lại sau.              |

`429` (đăng nhập sai nhiều lần): đọc header `Retry-After`, hiện "Thử lại sau X phút". Lỗi `5xx` / mất mạng: cho **thử lại**;
riêng `POST /me/orders` thử lại với **cùng `Idempotency-Key`** là an toàn.

## 10. Thử nhanh bằng curl (máy dev)

```bash
G=http://localhost:3100/api
# 1) đăng nhập
TOKEN=$(curl -s -X POST $G/identity/auth/login -H 'content-type: application/json' \
  -d '{"email":"user@gmail.com","password":"12345678"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).access_token')
# 2) xem sản phẩm, lấy id biến thể
curl -s "$G/commerce/public/products?limit=5"
# 3) thêm giỏ (variantId 9, số lượng 2)
curl -s -X PUT $G/commerce/me/cart/items/9 -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"quantity":2}'
# 4) đặt đơn
curl -s -X POST $G/commerce/me/orders -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -H "idempotency-key: $(node -pe 'crypto.randomUUID()')" \
  -d '{"delivery_info":{"full_name":"Nguyễn Văn A","phone":"0912345678","address":"12 Lý Thường Kiệt, Hà Nội"}}'
# 5) lấy form thanh toán (thay DH… bằng mã đơn ở bước 4)
curl -s -X POST $G/commerce/me/orders/DH261208NWUU2WS7/checkout -H "authorization: Bearer $TOKEN"
# 6) hỏi lại đơn
curl -s $G/commerce/me/orders/DH261208NWUU2WS7 -H "authorization: Bearer $TOKEN"
```

Tài khoản test trên máy dev: `user@gmail.com` / `12345678` (mọi tài khoản test mật khẩu `12345678`).

## 11. Lưu ý khi ghép

- Cổng thanh toán đang ở chế độ **sandbox** của SePay (không trừ tiền thật) cho tới khi nhóm bật `production`. Khi đó chỉ
  đổi `action_url` trong response, app **không** cần sửa gì.
- Sau khi trả tiền, đơn đổi sang `PAID` do **BE nhận thông báo từ SePay**; nếu IPN chưa cấu hình thì đơn sẽ không tự lên
  `PAID` (lúc dev, nhờ BE giả lập hoặc cấu hình IPN theo mục 8 của [api-commerce.md](api-commerce.md)).
- Giỏ hàng nằm ở Redis của commerce, **có thể mất khi VPS khởi động lại**: mở app luôn gọi `GET /me/cart` để đồng bộ,
  đừng coi giỏ lưu trong máy là nguồn đúng.
- Ảnh sản phẩm là đường dẫn chữ (`image_url`); app chỉ hiển thị, không tải ảnh lên qua commerce.
