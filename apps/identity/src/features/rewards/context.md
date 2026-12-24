# Rewards

Fan đổi Xu lấy quà, nhận mã `GQ-XXXXXXXX`; ban tổ chức (BTC) tra mã và đánh dấu đã trao.

## Dữ liệu sở hữu

- `rewards`: quà (tên, ảnh, giá Xu, số lượng còn, hạn đổi). Quà mẫu nạp bằng `npx nx run identity:seed-rewards`; chạy lại
  không ghi đè quà đã có.
- `reward_redemptions`: lượt đổi, unique `user_id`+`reward_id` và unique `code`; `delivered_at` null là chưa nhận quà.
- Ghi dòng âm vào `coin_transactions` của `features/missions` (`reason = REWARD`, `ref` = id quà).

## API

| Method | Path                               | Quyền                 |
| ------ | ---------------------------------- | --------------------- |
| GET    | `/public/rewards`                  | `@Public`             |
| POST   | `/me/rewards/:id/redeem`           | `@UserRoute`          |
| GET    | `/me/redemptions`                  | `@UserRoute`          |
| GET    | `/admin/redemptions?code=`         | `REDEMPTIONS_LIST`    |
| POST   | `/admin/redemptions/:code/deliver` | `REDEMPTIONS_DELIVER` |

## Luật

- Mỗi fan đổi mỗi món một lần. Gọi lại thì trả đúng lượt cũ, không trừ thêm Xu.
- Đổi quà chạy trong một transaction và khóa dòng `users` của fan trước, vì số dư là tổng sổ Xu, không có dòng số dư để
  khóa. Bỏ khóa này thì hai lượt đổi cùng lúc có thể làm âm Xu.
- Lỗi khi đổi: 404 `REWARD_NOT_FOUND`; 409 `REWARD_EXPIRED`, `NOT_ENOUGH_COINS`, `REWARD_OUT_OF_STOCK`.
- Mỗi mã trao một lần: lần sau 409 `REDEMPTION_ALREADY_DELIVERED`; mã sai 404 `REDEMPTION_NOT_FOUND`.
- Quà tắt (`is_active = false`) không hiện và không đổi được; mã đã đổi vẫn dùng được.
- Chưa làm: hoàn Xu, hủy lượt đổi, thêm/sửa quà từ CMS.

## Phụ thuộc

- `users`, `features/missions` (sổ Xu), `@org/guards`.
