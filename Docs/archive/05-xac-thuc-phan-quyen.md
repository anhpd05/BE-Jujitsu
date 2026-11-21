# 05 — Xác thực và phân quyền

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

## Hai cổng đăng nhập và các loại danh tính

Hệ thống có **hai cổng** cho người vận hành, theo cách MMA làm (`config/policies.js`: `checkAdminSession` cho CMS, `checkSessionRef` cho cổng Trọng tài):

| Cổng | Ai dùng | Làm gì | Chạy ở đâu |
|---|---|---|---|
| **CMS** (Web quản trị) | Admin, BTC, nhân viên | Quản lý giải, VĐV, lịch, phân công, vé; tạo và đặt lại tài khoản Trọng tài; sửa kết quả sau trận, xử lý `result_conflicts` | `app.<tên miền>` trên VPS |
| **Cổng Trọng tài** (giao diện chấm điểm) | Trọng tài | Mở giao diện chấm điểm của thảm; mở trận, hết hiệp, duyệt hiệp, chốt kết quả, hủy trận; tạo và duyệt PIN cho giám định | Laptop sân (`scoring · venue`), tablet nối qua LAN của sân |

**Trọng tài** (viết hoa) là người đăng nhập cổng Trọng tài, ngồi bàn cạnh thảm và bấm theo hiệu lệnh của **trọng tài chính**.
Trọng tài chính đứng trên thảm bắt trận, trực tiếp can thiệp giữa hai võ sĩ, **không dùng phần mềm**.

| Ai | Đăng nhập bằng | Ai cấp | Lưu ở |
|---|---|---|---|
| Admin, BTC, nhân viên, fan | Email + mật khẩu (không đăng nhập bằng số điện thoại) | `identity` | JWT (access token) + refresh token trong `identity_db` |
| Trọng tài | Email + mật khẩu của **tài khoản Trọng tài**, đăng nhập vào laptop sân qua LAN | BTC tạo trên CMS, gắn vào hồ sơ trọng tài trong `competition` (như `headjudge/register` của MMA) | Mã băm mật khẩu trong `competition_db` (`referees`); đồng bộ xuống laptop sân trong gói ngày; phiên trong `redis-venue` |
| Giám định | **Mã PIN** do Trọng tài tạo trên cổng Trọng tài, dùng một lần, hiệu lực 5 phút, Trọng tài duyệt | `scoring` | Phiên trong `redis-scoring` (hoặc do laptop sân kiểm khi mất mạng), không có bảng user |
| SePay (IPN, W1) | Header `X-Secret-Key`, so sánh bằng hàm **chống timing attack** với `SEPAY_IPN_SECRET`; merchant cấu hình IPN Auth Type = `SECRET_KEY` | SePay | `commerce` kiểm secret. Secret này **tách riêng** khỏi `SEPAY_MERCHANT_SECRET` (dùng để ký form checkout) |
| Laptop sân (kênh V) | Token thiết bị `DEVICE_TOKEN` (biến môi trường của laptop) | Cấp riêng cho thiết bị laptop sân (cách cấp chốt khi viết mã) | Gateway kiểm token và giới hạn tần suất; writer kiểm lại thiết bị được gán sân. **Token thiết bị không thay quyền Trọng tài** (xem mục "Token thiết bị của laptop sân") |

VĐV, CLB, HLV **không có tài khoản**; dữ liệu của họ do BTC nhập trong `competition`.

**Tạo tài khoản (BR11):** email đã đăng ký thì không tạo trùng: `POST /users` trả **409 `EMAIL_EXISTS`**. Fan tự đăng ký
(công khai). Tài khoản Trọng tài **không nằm trong `identity`**: nó là thông tin đăng nhập gắn vào hồ sơ trọng tài trong
`competition`, chỉ dùng cho cổng Trọng tài, và email cũng không được trùng giữa các trọng tài.

## Token

| Loại | Định dạng | Thời hạn | Ghi chú |
|---|---|---|---|
| Access token | JWT ký **RS256** bằng private key của `identity` | 15 phút | Gửi kèm mọi request trong header `Authorization: Bearer ...` |
| Refresh token | Chuỗi ngẫu nhiên, chỉ lưu hash trong `refresh_tokens` | 7 ngày (giả định, GĐ) | Mỗi lần làm mới thì cấp refresh token mới và thu hồi cái cũ (xoay vòng). **Phát hiện dùng lại (BR11):** refresh token đã dùng mà bị dùng lại thì trả **401** và thu hồi **cả chuỗi** token |

Nội dung access token:

```json
{
  "sub": 15,
  "roles": ["STAFF"],
  "perms": ["ATHLETE_READ", "ATHLETE_CREATE", "WEIGHIN_COMMIT"],
  "iat": 1792170100,
  "exp": 1792171000,
  "jti": "5f0c..."
}
```

- Payload **ai cũng đọc được** (chỉ là base64) nhưng **không sửa được**: sửa là chữ ký sai, service trả 401.
- Không đưa dữ liệu nhạy cảm (mật khẩu, số điện thoại) vào payload.
- `perms` là **id ngắn** của quyền để token gọn, không phải đường dẫn đầy đủ.
- Khi đăng nhập hoặc làm mới, `perms` và `roles` được ghi vào token; đổi quyền có hiệu lực chậm nhất 15 phút.

## Kiểm tra ở đâu

```mermaid
sequenceDiagram
  participant U as Client
  participant GW as Gateway
  participant CP as competition
  U->>GW: DELETE /api/competition/athletes/7 + JWT
  GW->>GW: 1. chữ ký + hạn (sai thì 401)
  GW->>CP: proxy, bỏ tiền tố /api/competition
  CP->>CP: 2. verify lại JWT bằng public key
  CP->>CP: 3. DELETE /athletes/:id -> ATHLETE_DELETE có trong perms? (không thì 403)
  CP->>CP: 4. luật nghiệp vụ: VĐV đã có trận chưa?
  CP-->>U: 204 / 403 / 409
```

| Bước | Ở đâu | Là nghiệp vụ? |
|---|---|---|
| 1. Token hợp lệ và còn hạn | Gateway (chặn sớm) | Không, kiểm tra kỹ thuật dùng chung |
| 2. Verify lại token | Từng service (phòng trường hợp bị gọi vòng qua gateway) | Không |
| 3. Có quyền thực hiện thao tác | Từng service, guard trong `libs/guards` | Có, nên **không** đặt ở gateway |
| 4. Được làm trên dữ liệu cụ thể | Service sở hữu dữ liệu | Có |

**Không service nào gọi `identity` để hỏi quyền.** Nếu làm vậy, `identity` sập là cả hệ thống đứng.

## Phân quyền theo method và path (giữ cách của MMA)

MMA kiểm tra quyền bằng cách so `req.method` và `req.route.path` với bảng `permissions`
(`api/policies/checkAdminSession.js:30-34`), nhưng truy vấn MySQL ở **mọi request**
(`api/services/Role/index.js:27-32`). ViJJ giữ cách so method và path, chỉ đổi nguồn dữ liệu quyền:

| | MMA | ViJJ |
|---|---|---|
| Bảng quyền | MySQL chung | `identity_db.permissions`, nạp từ danh mục chung |
| Gán quyền cho vai trò | `role_permissions` | Giữ nguyên, sửa trên màn phân quyền CMS |
| Lấy quyền của user | Truy vấn DB mỗi request | Ghi vào token lúc đăng nhập và làm mới |
| So method + path | Policy `checkAdminSession` | `PermissionGuard` trong `libs/guards` |
| Super admin | `role_id == 1` | Vai trò `SUPER_ADMIN` |
| Route chưa khai quyền | Cho qua nếu quên gắn policy | **Chặn**, trừ route đánh dấu `@Public()` |

### Danh mục quyền chung

Đặt ở `libs/constants/src/lib/permissions/catalog.ts`. Đây là **nguồn duy nhất**: script seed của `identity`
đọc nó để nạp bảng `permissions`; guard của các service đọc nó để tra method + path ra id quyền.

```ts
// Mỗi quyền ứng với đúng một endpoint của một service.
// path là đường dẫn route TRONG service (sau khi gateway bỏ tiền tố /api/<service>).
export const PERMISSIONS = {
  ATHLETE_DELETE: { module: 'competition', method: 'DELETE', path: '/athletes/:id', name: 'Xóa VĐV' },
  WEIGHIN_COMMIT: { module: 'competition', method: 'POST', path: '/registrations/:id/weigh-in', name: 'Chốt cân' },
  MATCH_OPEN:     { module: 'scoring',     method: 'POST', path: '/matches/:id/open', name: 'Mở trận' },
  REFUND_CONFIRM: { module: 'commerce',    method: 'POST', path: '/refunds/:id/confirm', name: 'Xác nhận hoàn tiền' },
} as const;
```

### Guard

```ts
// libs/guards/src/lib/permission.guard.ts
// Chạy sau JwtGuard. Không gọi service nào, chỉ đọc token và danh mục quyền.
canActivate(ctx: ExecutionContext): boolean {
  if (this.isPublic(ctx)) return true;                      // route @Public()
  const req = ctx.switchToHttp().getRequest();
  const user: JwtPayload = req.user;
  if (user.roles.includes('SUPER_ADMIN')) return true;
  const permId = findPermission(this.module, req.method, req.route.path);
  if (!permId) return false;                                // chưa khai quyền thì chặn
  return user.perms.includes(permId);
}
```

### Đánh đổi

Đổi quyền của vai trò thì có hiệu lực **chậm nhất 15 phút** (khi token được làm mới). MMA có hiệu lực
ngay vì đọc DB mỗi request, nhưng đổi lại mọi request phụ thuộc DB. Ghi đánh đổi này vào báo cáo.

## Route công khai và ngoại lệ xác thực

Route đánh dấu `@Public()` hoặc không dùng JWT người dùng:

| Service | Route |
|---|---|
| `identity` | Đăng nhập (`POST /auth/login`), fan đăng ký tài khoản (`POST /users`); làm mới token (`POST /auth/refresh`, xác thực bằng refresh token) |
| `competition` | GET giải, lịch đã công bố, sơ đồ, kết quả, bảng xếp hạng, hồ sơ VĐV, nội dung |
| `scoring` | Giám định nộp PIN (`POST /judges/pin-login`); xem điểm trực tiếp (socket phòng khán giả, `GET /matches/:id/snapshot` do scoring live phục vụ) |
| `commerce` | GET loại vé, sản phẩm; IPN SePay `POST /payments/sepay/ipn` (đường dẫn công khai `POST /api/commerce/payments/sepay/ipn`, tự kiểm `X-Secret-Key`) |

Bảng ngoại lệ (không dùng JWT người dùng):

| Endpoint | Cách xác thực | Vì sao không dùng JWT người dùng |
|---|---|---|
| `POST /auth/login`, `POST /users` | Công khai | Chưa có token |
| `POST /auth/refresh` | Refresh token (xoay vòng) | Dùng khi JWT hết hạn |
| `GET` công khai (lịch, snapshot, loại vé) | Không cần | Dữ liệu công khai, nginx cache 5 giây |
| `POST /payments/sepay/ipn` | Secret của SePay (`X-Secret-Key`), so sánh bằng hàm chống timing attack | Người gọi là SePay, không phải người dùng |
| Kênh V (`/matches/:id/open`, `/matches/:id/events`, `/matches/:id/rounds/:n/approve`, `/matches/:id/finish`) | Token thiết bị của laptop sân (`DEVICE_TOKEN`) | Người gọi là thiết bị; ở sân có thể mất mạng lâu hơn hạn JWT |

Fan chỉ thao tác trên dữ liệu của chính mình (BR10): service so `order.user_id` với `sub` trong token.

### Token thiết bị của laptop sân

Token thiết bị chỉ chứng minh "đây là laptop sân được cấp". Nó **không thay quyền Trọng tài**: writer kiểm thiết bị
được gán đúng thảm và người thao tác (phiên Trọng tài hoặc phiên giám định mà laptop sân đã xác thực) khớp với
phân công trong gói ngày. BR3 (chỉ Trọng tài được phân công cho thảm mới mở trận) vẫn do `scoring` và `competition`
kiểm.

## Cổng Trọng tài: đăng nhập ở laptop sân

Theo cách MMA chấm tại sân: trước giải **đồng bộ tài khoản xuống máy tại sân**, rồi chấm qua **mạng nội bộ** với
server chạy ngay tại sân (MMA: `scripts/prepare-local`, xuất cả bảng `referees` về máy local). ViJJ làm tương tự,
nhưng máy tại sân chỉ chạy `scoring · venue` + `redis-venue`, không chạy cả hệ thống.

1. BTC tạo tài khoản Trọng tài trên CMS (email + mật khẩu, lưu **mã băm** bcrypt vào `referees` của `competition_db`)
   và phân công Trọng tài cho thảm.
2. Sáng ngày thi đấu, laptop sân tải **gói ngày có chữ ký**, trong đó có tài khoản của các Trọng tài được phân công
   hôm đó (`refereeId`, email, mã băm mật khẩu, thảm). Không bao giờ chứa mật khẩu gốc.
3. Trọng tài mở cổng Trọng tài trên tablet (trỏ tới laptop sân qua LAN) và đăng nhập. Laptop so mật khẩu với mã băm
   trong gói ngày, tạo phiên trong `redis-venue` gắn với Trọng tài và thảm. Đăng nhập **luôn diễn ra ở laptop**, nên có
   hay mất Internet đều như nhau.
4. Từ cổng Trọng tài, Trọng tài mở giao diện chấm điểm của thảm. Mọi thao tác gửi kèm phiên; laptop đẩy lên writer qua
   kênh V, ghi `refereeId` của Trọng tài vào thao tác để writer đối chiếu với phân công trong gói ngày.
5. Đổi hoặc đặt lại mật khẩu làm trên CMS; ở sân có hiệu lực từ lần tải gói ngày kế tiếp.

Cổng Trọng tài không dùng JWT của `identity` và không dùng được ở CMS. Trọng tài không vào CMS.

## Giám định đăng nhập bằng PIN

Cơ chế lấy từ MMA (`judge/create-pin` sau `checkSessionRef`, `api/services/Scoring/judge.js:25-66`,
`socket/on-submit-pin.js`, `socket/on-approve-judge.js`), rút gọn cho Jujitsu:

1. Trọng tài (đã đăng nhập cổng Trọng tài) tạo PIN cho một ghế giám định ở thảm của mình: `scoring:pin:{pin}`, hết hạn 5 phút.
2. Giám định nhập PIN trên tablet → `scoring:pin-pending:{token}` → Trọng tài **duyệt** (BR9).
3. Duyệt xong, PIN bị xóa (**dùng một lần**), `scoring` tạo `scoring:judge-session:{sessionId}` gắn với thảm và ghế,
   rồi trả `sessionId` cho tablet.
4. Tablet dùng `sessionId` để kết nối socket và gửi điểm. Phiên giữ qua nhiều trận trên cùng thảm.

Route PIN là `@Public()`; phiên do chính `scoring` kiểm tra. Phiên giám định **không phải JWT** và không dùng được ở
service khác.

**Khi sân mất mạng (kiểm PIN ngoại tuyến, BR9):** laptop sân kiểm PIN bằng danh sách mã băm PIN trong **gói ngày có
chữ ký** và tự đánh dấu PIN đã dùng (dùng một lần). Hiệu lực 5 phút tính theo **đồng hồ của laptop**. Trọng tài vẫn
phải duyệt giám định trước khi phiên được tạo.

## Khóa ký

| Khóa | Ai giữ | Cách phát |
|---|---|---|
| `jwt-private.pem` | Chỉ `identity` | Mount file vào container `identity` |
| `jwt-public.pem` | Gateway, `competition`, `scoring`, `commerce` | Mount file chỉ đọc; **không** lấy qua mạng lúc chạy |

Thư mục `keys/` nằm trong `.gitignore`; có script sinh cặp khóa cho môi trường dev.
