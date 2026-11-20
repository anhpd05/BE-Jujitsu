// ① CHỌN CÔNG CỤ: identity cần những biến môi trường nào?
//
//   httpEnv(3001)  ← PORT, mặc định 3001
//   databaseEnv    ← DATABASE_URL, bắt buộc, phải là postgresql://
//        │
//        ▼ composeEnv ghép 2 phiếu thành 1 hàm kiểm
//   validateEnv    ← app.module.ts (bước ②) đưa hàm này cho ConfigModule.forRoot({ validate })
//
// Giá trị lấy từ đâu: Nx nạp apps/identity/.env khi `nx serve` (dev), Docker compose cấp khi chạy trên VPS.
// Thêm biến mới cho identity (vd JWT_PRIVATE_KEY_PATH): thêm một phiếu vào composeEnv ở đây.
import { databaseEnv } from '@org/configuration/database.env';
import { httpEnv } from '@org/configuration/http.env';
import { composeEnv } from '@org/configuration/validate-env';

export const validateEnv = composeEnv(httpEnv(3001), databaseEnv);

export type IdentityEnv = ReturnType<typeof validateEnv>; // ← { PORT: number; DATABASE_URL: string }
