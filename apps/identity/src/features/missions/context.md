# Missions

Nhiệm vụ ngày/tuần, sổ Xu và chuỗi đăng nhập 7 ngày cho app fan; CMS cấu hình nhiệm vụ. Xu dùng để đổi quà
(`features/rewards`).

## Dữ liệu sở hữu

- `missions` (mã unique khi chưa xóa), `user_missions` (tiến độ theo `user_id`, `mission_id`, `period_key`),
  `coin_transactions` (sổ Xu, unique `user_id`+`reason`+`ref`), `login_streaks` (một dòng mỗi fan).
- Số dư = tổng `coin_transactions.amount` (không có cột số dư riêng nên không lệch). `reason = REWARD` là dòng trừ Xu do
  `features/rewards` ghi, `amount` âm.
- Redis: `identity:mission-progress:<user>` đếm số lần báo tiến độ trong 60 giây.

## API

| Method        | Path                                    | Quyền                                |
| ------------- | --------------------------------------- | ------------------------------------ |
| GET           | `/me/missions?period=DAILY\|WEEKLY`     | `@UserRoute`                         |
| POST          | `/me/missions/:code/progress` `{ ref }` | `@UserRoute`                         |
| POST          | `/me/missions/:code/claim`              | `@UserRoute`                         |
| GET           | `/me/wallet`, `/me/streak`              | `@UserRoute`                         |
| POST          | `/me/streak/claim`                      | `@UserRoute`                         |
| GET, POST     | `/admin/missions`                       | `MISSIONS_LIST`, `MISSIONS_CREATE`   |
| PATCH, DELETE | `/admin/missions/:id`                   | `MISSIONS_UPDATE`, `MISSIONS_DELETE` |
| GET           | `/admin/users/:id/wallet`               | `USERS_WALLET_VIEW`                  |

## Luật

- Kỳ theo giờ VN: ngày `YYYY-MM-DD`, tuần ISO `YYYY-Www` (bắt đầu thứ Hai).
- Xu thưởng lấy từ `missions.reward`, không nhận từ client. Nhận thưởng trong transaction + `FOR UPDATE`; chưa đủ hoặc
  đã nhận → 409 `MISSION_NOT_CLAIMABLE`.
- `progress` chỉ cho `tracking = CLIENT` (400 `MISSION_NOT_CLIENT_TRACKED`); `ref` trùng trong kỳ không cộng; quá 30
  lần/phút → 429 `TOO_MANY_PROGRESS`.
- `LOGIN`: cộng khi fan đọc `GET /me/missions` lần đầu trong ngày (ref = ngày VN). Không gắn vào luồng đăng nhập để lỗi
  nhiệm vụ không chặn đăng nhập.
- Chuỗi 7 ngày `10,10,20,20,30,30,100`; bỏ lỡ một ngày thì về 0, đủ 7 thì bắt đầu chuỗi mới; nhận lại trong ngày → 409
  `STREAK_ALREADY_CLAIMED`.
- Nhiệm vụ đã có người nhận thưởng không xóa được: 409 `MISSION_IN_USE` (tắt `is_active`).
- Chưa làm: `BUY_PRODUCT` tự cộng khi commerce báo đơn đã thanh toán (cần sự kiện RabbitMQ); hiện tắt ở CMS.

## Phụ thuộc

- `users` (khóa ngoại `user_id`), `@org/configuration/redis.module`, `@org/guards`.
