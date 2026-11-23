// Chạy: npx nx run identity:migrate | identity:seed (Nx nạp apps/identity/.env). DB dùng chung với production: hỏi nhóm trước khi chạy.
import 'reflect-metadata';
import { buildTypeOrmOptions } from '@org/configuration/typeorm.options';
import { SUPER_ADMIN, type RoleCode } from '@org/guards/auth.model';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { BCRYPT_COST } from '../../common/constants';
import { generateId, normalizeEmail } from '../../common/utils';
import { validateSeedEnv } from '../../config/env.validation';
import { Admin } from '../../features/admins/entities/admin.entity';
import { Permission } from '../../features/permissions/entities/permission.entity';
import { Role } from '../../features/roles/entities/role.entity';
import { User } from '../../features/users/entities/user.entity';
import { InitIdentity1763700000000 } from './1763700000000-init-identity';

const ROLES: { code: RoleCode; name: string }[] = [
  { code: 'SUPER_ADMIN', name: 'Quản trị cao nhất' },
  { code: 'ADMIN', name: 'Quản trị' },
  { code: 'STAFF', name: 'Nhân viên' },
];

// Tạo DataSource (kết nối TypeORM) tới `databaseUrl`, chỉ nạp entity và migration của identity.
function createDataSource(databaseUrl: string) {
  return new DataSource(
    buildTypeOrmOptions(databaseUrl, {
      entities: [User, Admin, Role, Permission],
      migrations: [InitIdentity1763700000000],
    }),
  );
}

// Chạy các migration chưa áp lên DB (DATABASE_URL), in số migration đã áp và số bảng; thiếu DATABASE_URL thì lỗi.
async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
  const dataSource = await createDataSource(databaseUrl).initialize();
  try {
    const appliedMigrations = await dataSource.runMigrations({
      transaction: 'all',
    });
    const [{ count: tableCount }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('users','admins','roles','permissions','role_permissions')`,
    );
    console.log(
      `Đã áp ${appliedMigrations.length} migration, bảng: ${tableCount}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

// Seed 3 role và một SUPER_ADMIN nếu chưa có; chạy trong 1 transaction, env seed sai thì lỗi.
async function seedRolesAndSuperAdmin() {
  const env = validateSeedEnv(process.env);
  const dataSource = await createDataSource(env.DATABASE_URL).initialize();
  try {
    await dataSource.transaction(async (manager) => {
      // Quyền không seed ở đây: PermissionSyncService tự quét @AdminRoute({ module, name }) mỗi lần identity khởi động.
      await manager.upsert(Role, ROLES, ['code']);
      console.log(`Role: ${ROLES.length}`);

      // Không đụng role_permissions: gán quyền cho role là việc của người quản trị.
      const superAdminRole = await manager.findOneByOrFail(Role, {
        code: SUPER_ADMIN,
      });
      const superAdminExists = await manager.existsBy(Admin, {
        roleId: superAdminRole.id,
      });
      if (superAdminExists) {
        console.log('SUPER_ADMIN đã tồn tại, bỏ qua');
        return;
      }
      await manager.insert(Admin, {
        id: generateId('ad'),
        email: normalizeEmail(env.SEED_SUPER_ADMIN_EMAIL),
        passwordHash: await bcrypt.hash(
          env.SEED_SUPER_ADMIN_PASSWORD,
          BCRYPT_COST,
        ),
        fullName: 'Super Admin',
        roleId: superAdminRole.id,
      });
      console.log('Đã tạo SUPER_ADMIN');
    });
  } finally {
    await dataSource.destroy();
  }
}

// Tên lệnh trên dòng lệnh (node cli.js migrate|seed) → hàm chạy.
const commandHandlers: Record<string, () => Promise<void>> = {
  migrate: runMigrations,
  seed: seedRolesAndSuperAdmin,
};
const runCommand = commandHandlers[process.argv[2] ?? ''];

if (!runCommand) {
  console.error('Cách dùng: node cli.js migrate|seed');
  process.exitCode = 1;
} else {
  // Chỉ in message: lỗi kết nối có thể kèm chuỗi DATABASE_URL trong stack.
  runCommand().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
