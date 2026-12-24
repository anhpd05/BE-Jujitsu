// Danh sách entity và migration của identity, dùng chung cho cli.ts (migrate, seed), TypeORM CLI (migration-generate)
// và test migrations.spec.ts. Thêm migration mới: thêm class vào cuối IDENTITY_MIGRATIONS.
import 'reflect-metadata';
import { buildTypeOrmOptions } from '@org/configuration/typeorm.options';
import { DataSource } from 'typeorm';
import { Admin } from '../../features/admins/entities/admin.entity';
import { Permission } from '../../features/permissions/entities/permission.entity';
import { Role } from '../../features/roles/entities/role.entity';
import { User } from '../../features/users/entities/user.entity';
import { CoinTransaction } from '../../features/missions/entities/coin-transaction.entity';
import { LoginStreak } from '../../features/missions/entities/login-streak.entity';
import { Mission } from '../../features/missions/entities/mission.entity';
import { UserMission } from '../../features/missions/entities/user-mission.entity';
import { Redemption } from '../../features/rewards/entities/redemption.entity';
import { Reward } from '../../features/rewards/entities/reward.entity';
import { InitIdentity1763700000000 } from './1763700000000-init-identity';
import { AlignRolePermissionsJunction1795423884264 } from './1795423884264-AlignRolePermissionsJunction';
import { DropAccountChecks1795426124620 } from './1795426124620-DropAccountChecks';
import { DropPermissionMethodCheck1795427075146 } from './1795427075146-DropPermissionMethodCheck';
import { AddTimestampsAndSoftDelete1795442432445 } from './1795442432445-AddTimestampsAndSoftDelete';
import { AddPermissionCodeAndRoleSystem1795462692795 } from './1795462692795-AddPermissionCodeAndRoleSystem';
import { AddMissionsAndCoinLedger1796788974827 } from './1796788974827-AddMissionsAndCoinLedger';
import { AddUserAvatarUrl1798133160000 } from './1798133160000-AddUserAvatarUrl';
import { AddRewards1798138167643 } from './1798138167643-AddRewards';

export const IDENTITY_ENTITIES = [
  User,
  Admin,
  Role,
  Permission,
  Mission,
  UserMission,
  CoinTransaction,
  LoginStreak,
  Reward,
  Redemption,
];

// Theo thứ tự chạy; khai tường minh, không dùng glob vì webpack gộp code vào một file.
export const IDENTITY_MIGRATIONS = [
  InitIdentity1763700000000,
  AlignRolePermissionsJunction1795423884264,
  DropAccountChecks1795426124620,
  DropPermissionMethodCheck1795427075146,
  AddTimestampsAndSoftDelete1795442432445,
  AddPermissionCodeAndRoleSystem1795462692795,
  AddMissionsAndCoinLedger1796788974827,
  AddUserAvatarUrl1798133160000,
  AddRewards1798138167643,
];

// Tạo DataSource (kết nối TypeORM) tới `databaseUrl`, chỉ nạp entity và migration của identity.
export function createIdentityDataSource(databaseUrl: string): DataSource {
  return new DataSource(
    buildTypeOrmOptions(databaseUrl, {
      entities: IDENTITY_ENTITIES,
      migrations: IDENTITY_MIGRATIONS,
    }),
  );
}

// TypeORM CLI (npx nx run identity:migration-generate) đọc export default này; DATABASE_URL do Nx nạp từ apps/identity/.env.
export default createIdentityDataSource(process.env.DATABASE_URL ?? '');
