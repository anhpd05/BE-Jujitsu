// PHIẾU KIỂM "http": app nào mở cổng HTTP thì chọn phiếu này ở bước ① (env.validation.ts).
//   httpEnv(3001)  ← mỗi app một cổng mặc định khác nhau (gateway 3000, identity 3001, ...)
//   → kết quả { PORT: number }, sau đó main.ts lấy ra bằng ConfigService.getOrThrow('PORT')
import { type EnvSlice, readPort } from './validate-env';

export interface HttpEnv {
  PORT: number;
}

export const httpEnv =
  (defaultPort: number): EnvSlice<HttpEnv> =>
  (raw, errors) => ({ PORT: readPort(raw, 'PORT', defaultPort, errors) });
