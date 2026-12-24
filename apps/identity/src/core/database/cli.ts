// Chạy: npx nx run identity:migrate | identity:seed | identity:seed-rewards (Nx nạp apps/identity/.env). DB dùng chung với production: hỏi nhóm trước khi chạy.
import 'reflect-metadata';
import { SUPER_ADMIN, type RoleCode } from '@org/guards/auth.model';
import * as bcrypt from 'bcrypt';
import { BCRYPT_COST } from '../../common/constants';
import { generateId, normalizeEmail } from '../../common/utils';
import { validateSeedEnv } from '../../config/env.validation';
import { Admin } from '../../features/admins/entities/admin.entity';
import { Reward } from '../../features/rewards/entities/reward.entity';
import { Role } from '../../features/roles/entities/role.entity';
import { createIdentityDataSource } from './data-source';

// 3 role hệ thống; upsert theo code nên chạy seed lại thì cập nhật tên và is_system, không tạo trùng.
const ROLES: { code: RoleCode; name: string; isSystem: boolean }[] = [
  { code: 'SUPER_ADMIN', name: 'Quản trị cao nhất', isSystem: true },
  { code: 'ADMIN', name: 'Quản trị', isSystem: true },
  { code: 'STAFF', name: 'Nhân viên', isSystem: true },
];

// Quà mẫu cho màn Đổi quà. Ảnh minh họa của Pexels (miễn phí, không cần ghi nguồn).
const REWARDS = [
  {
    code: 'BANG_QUAN_TAY',
    name: 'Băng quấn tay',
    price: 50,
    stock: 50,
    photo: 9944009,
  },
  {
    code: 'MOC_KHOA_DAI_VO',
    name: 'Móc khóa đai võ',
    price: 100,
    stock: 30,
    photo: 6253308,
  },
  {
    code: 'KHAN_TAP_VO',
    name: 'Khăn tập võ',
    price: 200,
    stock: 20,
    photo: 7992072,
  },
  {
    code: 'DAI_VO_LUU_NIEM',
    name: 'Đai võ lưu niệm',
    price: 300,
    stock: 10,
    photo: 17292077,
  },
];
const REWARDS_EXPIRE_AT = new Date('2027-01-31T23:59:59+07:00');

// Chạy các migration chưa áp lên DB (DATABASE_URL), in số migration đã áp và số bảng; thiếu DATABASE_URL thì lỗi.
async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
  const dataSource = await createIdentityDataSource(databaseUrl).initialize();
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
  const dataSource = await createIdentityDataSource(
    env.DATABASE_URL,
  ).initialize();
  try {
    await dataSource.transaction(async (manager) => {
      // Quyền không seed ở đây: PermissionSyncService ghi danh mục @org/contracts/permissions mỗi lần identity khởi động.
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

// Thêm các quà mẫu chưa có (theo code); quà đã có thì giữ nguyên để không ghi đè số lượng còn lại.
async function seedRewards() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
  const dataSource = await createIdentityDataSource(databaseUrl).initialize();
  try {
    const values = REWARDS.map(({ photo, ...reward }, index) => ({
      ...reward,
      imageUrl: `https://images.pexels.com/photos/${photo}/pexels-photo-${photo}.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=400&h=400`,
      expiresAt: REWARDS_EXPIRE_AT,
      displayOrder: index,
    }));
    await dataSource
      .createQueryBuilder()
      .insert()
      .into(Reward)
      .values(values)
      .orIgnore()
      .execute();
    console.log(
      `Quà trong DB: ${await dataSource.getRepository(Reward).count()}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

// Tên lệnh trên dòng lệnh (node cli.js migrate|seed|seed-rewards) → hàm chạy.
const commandHandlers: Record<string, () => Promise<void>> = {
  migrate: runMigrations,
  seed: seedRolesAndSuperAdmin,
  'seed-rewards': seedRewards,
};
const runCommand = commandHandlers[process.argv[2] ?? ''];

if (!runCommand) {
  console.error('Cách dùng: node cli.js migrate|seed|seed-rewards');
  process.exitCode = 1;
} else {
  // Chỉ in message: lỗi kết nối có thể kèm chuỗi DATABASE_URL trong stack.
  runCommand().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
