// Chạy: npx nx run commerce:migrate (Nx nạp apps/commerce/.env). DB dùng chung cả nhóm: hỏi nhóm trước khi chạy.
import 'reflect-metadata';
import { createCommerceDataSource } from './data-source';

// Chạy các migration chưa áp lên DB (DATABASE_URL), in số migration đã áp và số bảng; thiếu DATABASE_URL thì lỗi.
async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
  const dataSource = await createCommerceDataSource(databaseUrl).initialize();
  try {
    const appliedMigrations = await dataSource.runMigrations({
      transaction: 'all',
    });
    const [{ count: tableCount }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('products','product_variants','shop_orders','shop_order_items','payments','payment_ipn_logs','ticket_sessions','ticket_zones','ticket_orders','tickets')`,
    );
    console.log(
      `Đã áp ${appliedMigrations.length} migration, bảng: ${tableCount}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

// Tên lệnh trên dòng lệnh (node cli.js migrate) → hàm chạy.
const commandHandlers: Record<string, () => Promise<void>> = {
  migrate: runMigrations,
};
const runCommand = commandHandlers[process.argv[2] ?? ''];

if (!runCommand) {
  console.error('Cách dùng: node cli.js migrate');
  process.exitCode = 1;
} else {
  // Chỉ in message: lỗi kết nối có thể kèm chuỗi DATABASE_URL trong stack.
  runCommand().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
