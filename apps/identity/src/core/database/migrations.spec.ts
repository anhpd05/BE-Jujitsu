// Test chạy với Postgres thật: database identity_test trên cùng server với identity_db (URL lấy từ DATABASE_URL, đổi tên
// database), không đụng identity_db chung. Không có DATABASE_URL (CI) thì bỏ qua. Bảng, dữ liệu để lại cho nhóm xem.
// Giống vòng làm hằng ngày: sửa entity → identity:migration-generate → migrate. Quên sinh migration thì test này đỏ.
import type { DataSource } from 'typeorm';
import { createIdentityDataSource } from './data-source';

const TEST_DATABASE = 'identity_test';
// Lần chạy đầu áp mọi migration lên DB trống qua mạng VPS: cần hơn 5 giây mặc định của Jest.
const VPS_TIMEOUT_MS = 30_000;
const databaseUrl = process.env.DATABASE_URL ?? '';
const describeWithDatabase = databaseUrl ? describe : describe.skip;

// Đổi tên database trong DATABASE_URL thành identity_test, giữ host, user, mật khẩu.
function toTestDatabaseUrl(url: string): string {
  const testUrl = new URL(url);
  testUrl.pathname = `/${TEST_DATABASE}`;
  return testUrl.toString();
}

describeWithDatabase(
  `Migration identity (Postgres thật, ${TEST_DATABASE})`,
  () => {
    let dataSource: DataSource;

    beforeAll(async () => {
      dataSource = await createIdentityDataSource(
        toTestDatabaseUrl(databaseUrl),
      ).initialize();
      // Chốt chặn trước khi chạy DDL: chỉ được chạy migration trên identity_test, không bao giờ trên DB chung.
      const [{ name }] = await dataSource.query<{ name: string }[]>(
        'SELECT current_database() AS name',
      );
      if (name !== TEST_DATABASE) {
        throw new Error(
          `Test migration chỉ chạy trên ${TEST_DATABASE}, đang nối ${name}`,
        );
      }
    }, VPS_TIMEOUT_MS);

    afterAll(async () => {
      await dataSource?.destroy();
    });

    it(
      'chạy hết migration thì entity khớp DB: migration-generate không còn gì để sinh',
      async () => {
        await dataSource.runMigrations({ transaction: 'all' });

        // Cùng phép so mà migration-generate dùng; còn câu SQL nào nghĩa là entity đã đổi mà chưa sinh migration.
        const pending = await dataSource.driver.createSchemaBuilder().log();
        expect(pending.upQueries.map((sql) => sql.query)).toEqual([]);
      },
      VPS_TIMEOUT_MS,
    );
  },
);
