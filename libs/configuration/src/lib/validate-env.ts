// BỘ CÔNG CỤ KIỂM BIẾN MÔI TRƯỜNG — dùng ở bước ① của mọi app
//
//   apps/<app>/src/config/env.validation.ts
//     validateEnv = composeEnv(httpEnv(3001), databaseEnv)   ← app chọn các "phiếu kiểm" nó cần
//                        │
//   app.module.ts        ▼
//     ConfigModule.forRoot({ validate: validateEnv })        ← NestJS chạy kiểm 1 lần lúc khởi động
//        đúng → cất giá trị đã kiểm vào ConfigService (cái tủ)
//        sai  → báo MỌI lỗi một lần, app dừng ngay (không đợi tới lúc có request mới hỏng)
//
// Trong file:
//   readPort, readUrl  ← dụng cụ kiểm từng biến (dùng lại ở http.env, database.env, ...)
//   composeEnv         ← bếp trưởng: chạy hết các phiếu, gom lỗi, trả kết quả đã kiểm

export type RawEnv = Record<string, unknown>; // ← process.env thô: mọi giá trị đều là chuỗi

// Một "phiếu kiểm" (slice): đọc env thô → ghi lỗi vào `errors` → trả phần đã kiểm, đúng kiểu.
export type EnvSlice<T extends object> = (raw: RawEnv, errors: string[]) => T;

// Phần kiểu dữ liệu bên dưới chỉ để TypeScript hiểu: ghép { PORT } + { DATABASE_URL }
// thành { PORT; DATABASE_URL }. Không chạy gì lúc runtime.
type SliceResult<S> = S extends EnvSlice<infer T> ? T : never;
type UnionToIntersection<U> = (
  U extends unknown ? (value: U) => void : never
) extends (value: infer I) => void
  ? I
  : never;

export type EnvOf<S extends EnvSlice<object>[]> = UnionToIntersection<
  SliceResult<S[number]>
>;

export function composeEnv<S extends EnvSlice<object>[]>(
  ...slices: S
): (raw: RawEnv) => EnvOf<S> {
  return (raw) => {
    const errors: string[] = []; //                              ← tờ ghi lỗi chung cho mọi phiếu
    const env = Object.assign({}, ...slices.map((slice) => slice(raw, errors))); // ← chạy từng phiếu, gộp kết quả
    if (errors.length > 0) {
      // ← báo hết lỗi một lần, để sửa .env một lượt thay vì chạy lại nhiều lần
      throw new Error(`Cấu hình môi trường sai:\n- ${errors.join('\n- ')}`);
    }
    return env as EnvOf<S>; //                                   ← vd { PORT: 3001, DATABASE_URL: "postgresql://…" }
  };
}

// Kiểm cổng: "4001" → 4001 (số). Bỏ trống → dùng `fallback`.
// Chỉ nhận số nguyên thập phân 1-65535: từ chối "abc", "0x0BB9", "3001.5".
export function readPort(
  raw: RawEnv,
  key: string,
  fallback: number,
  errors: string[],
): number {
  const value = raw[key];
  if (value === undefined || value === '') {
    return fallback; //                     ← không đặt PORT: dùng cổng mặc định của app
  }
  const text = String(value);
  const port = Number(text);
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) {
    errors.push(`${key} không hợp lệ: ${text}`); // ← ghi lỗi, chưa dừng: để composeEnv gom đủ rồi báo
    return fallback;
  }
  return port;
}

// Kiểm chuỗi kết nối bắt buộc: phải có, và bắt đầu bằng một trong `prefixes` (vd postgresql://).
// ⚠ KHÔNG BAO GIỜ in giá trị ra lỗi: chuỗi kết nối chứa MẬT KHẨU DB, in ra là lộ trong log Docker/CI.
export function readUrl(
  raw: RawEnv,
  key: string,
  prefixes: readonly string[],
  errors: string[],
): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`Thiếu ${key}`); //        ← chỉ nói TÊN biến bị thiếu
    return '';
  }
  const matched = prefixes.find((prefix) => value.startsWith(prefix));
  if (!matched || value.length === matched.length) {
    errors.push(`${key} phải bắt đầu bằng ${prefixes.join(' hoặc ')}`); // ← nói cần gì, không nói giá trị đang có
    return '';
  }
  return value;
}
