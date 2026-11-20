// PHIẾU KIỂM "database": service dùng PostgreSQL chọn phiếu này ở bước ① (env.validation.ts).
//   Dùng cho: identity_db, competition_db, commerce_db — mỗi service chỉ có DATABASE_URL của chính nó.
//   → kết quả { DATABASE_URL }, sau đó app.module.ts lấy ra đưa cho buildTypeOrmModuleOptions để kết nối
import { type EnvSlice, readUrl } from './validate-env';

export interface DatabaseEnv {
  DATABASE_URL: string;
}

export const databaseEnv: EnvSlice<DatabaseEnv> = (raw, errors) => ({
  DATABASE_URL: readUrl(
    raw,
    'DATABASE_URL',
    ['postgresql://', 'postgres://'],
    errors,
  ),
});
