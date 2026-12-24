// Test với Postgres thật vì điều cần kiểm là khóa dòng và unique khi nhiều lượt đổi chạy cùng lúc: database identity_test
// trên cùng server với identity_db (URL lấy từ DATABASE_URL, đổi tên database). Không có DATABASE_URL (CI) thì bỏ qua.
// Dữ liệu để lại cho nhóm xem; mỗi lần chạy tạo fan và quà mới nên không ảnh hưởng nhau.
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { generateId } from '../../common/utils';
import { createIdentityDataSource } from '../../core/database/data-source';
import { CoinTransaction } from '../missions/entities/coin-transaction.entity';
import { User } from '../users/entities/user.entity';
import { Redemption } from './entities/redemption.entity';
import { Reward } from './entities/reward.entity';
import { RewardsService } from './rewards.service';

const TEST_DATABASE = 'identity_test';
const VPS_TIMEOUT_MS = 30_000;
const databaseUrl = process.env.DATABASE_URL ?? '';
const describeWithDatabase = databaseUrl ? describe : describe.skip;
const TOMORROW = new Date(Date.now() + 24 * 60 * 60 * 1000);

describeWithDatabase(`Đổi quà (Postgres thật, ${TEST_DATABASE})`, () => {
  let dataSource: DataSource;
  let service: RewardsService;

  beforeAll(async () => {
    const url = new URL(databaseUrl);
    url.pathname = `/${TEST_DATABASE}`;
    dataSource = await createIdentityDataSource(url.toString()).initialize();
    // Không tự chạy migration: migrations.spec.ts có thể đang chạy song song trên cùng database.
    if (await dataSource.showMigrations()) {
      throw new Error(
        `${TEST_DATABASE} còn thiếu migration: chạy migrations.spec.ts trước`,
      );
    }
    service = new RewardsService(
      dataSource,
      dataSource.getRepository(Reward),
      dataSource.getRepository(Redemption),
    );
  }, VPS_TIMEOUT_MS);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function createFan(coins: number): Promise<string> {
    const id = generateId('us');
    await dataSource.getRepository(User).insert({
      id,
      email: `${id}@test.local`,
      passwordHash: 'khong-dang-nhap',
      fullName: 'Fan thử đổi quà',
    });
    if (coins > 0) {
      await dataSource.getRepository(CoinTransaction).insert({
        userId: id,
        amount: coins,
        reason: 'MISSION',
        ref: 'TEST:nap',
      });
    }
    return id;
  }

  async function createReward(fields: Partial<Reward> = {}): Promise<number> {
    const { identifiers } = await dataSource.getRepository(Reward).insert({
      code: `TEST_${randomUUID()}`,
      name: 'Quà thử',
      imageUrl: 'https://example.com/a.jpg',
      price: 100,
      stock: 5,
      expiresAt: TOMORROW,
      isActive: false,
      ...fields,
    });
    return identifiers[0].id as number;
  }

  const activeReward = (fields: Partial<Reward> = {}) =>
    createReward({ isActive: true, ...fields });
  const stockOf = async (id: number) =>
    (await dataSource.getRepository(Reward).findOneByOrFail({ id })).stock;
  const balanceOf = async (userId: string) =>
    (await dataSource
      .getRepository(CoinTransaction)
      .sum('amount', { userId })) ?? 0;

  it(
    'đổi được thì trừ đúng Xu, giảm số lượng, có mã; bấm lại trả đúng mã cũ và không trừ thêm',
    async () => {
      const fan = await createFan(150);
      const reward = await activeReward();

      const first = await service.redeem(fan, reward);
      const again = await service.redeem(fan, reward);

      expect(first.redemption.code).toMatch(/^GQ-[A-HJ-NP-Z2-9]{8}$/);
      expect(first.balance).toBe(50);
      expect(again.redemption.code).toBe(first.redemption.code);
      expect(again.balance).toBe(50);
      expect(await balanceOf(fan)).toBe(50);
      expect(await stockOf(reward)).toBe(4);
      expect(await service.listMyRedemptions(fan)).toHaveLength(1);
    },
    VPS_TIMEOUT_MS,
  );

  it(
    'bấm cùng một món nhiều lần cùng lúc chỉ trừ một lần',
    async () => {
      const fan = await createFan(500);
      const reward = await activeReward();

      const results = await Promise.all(
        Array.from({ length: 5 }, () => service.redeem(fan, reward)),
      );

      expect(new Set(results.map((r) => r.redemption.code)).size).toBe(1);
      expect(await balanceOf(fan)).toBe(400);
      expect(await stockOf(reward)).toBe(4);
    },
    VPS_TIMEOUT_MS,
  );

  it(
    'đổi hai món cùng lúc mà chỉ đủ Xu cho một món thì một lượt bị từ chối, Xu không âm',
    async () => {
      const fan = await createFan(100);
      const rewards = [await activeReward(), await activeReward()];

      const results = await Promise.allSettled(
        rewards.map((id) => service.redeem(fan, id)),
      );

      const rejected = results.filter((r) => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(String(rejected[0].reason)).toContain('NOT_ENOUGH_COINS');
      expect(await balanceOf(fan)).toBe(0);
    },
    VPS_TIMEOUT_MS,
  );

  it(
    'hai fan giành món cuối cùng thì chỉ một người được, người kia không mất Xu',
    async () => {
      const fans = [await createFan(100), await createFan(100)];
      const reward = await activeReward({ stock: 1 });

      const results = await Promise.allSettled(
        fans.map((fan) => service.redeem(fan, reward)),
      );

      const loser = results.findIndex((r) => r.status === 'rejected');
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        String((results[loser] as PromiseRejectedResult).reason),
      ).toContain('REWARD_OUT_OF_STOCK');
      expect(await stockOf(reward)).toBe(0);
      expect(await balanceOf(fans[loser])).toBe(100);
    },
    VPS_TIMEOUT_MS,
  );

  it(
    'thiếu Xu, hết hạn, quà tắt hoặc không có thì không đổi được',
    async () => {
      const fan = await createFan(99);
      await expect(service.redeem(fan, await activeReward())).rejects.toThrow(
        'NOT_ENOUGH_COINS',
      );
      const expired = await activeReward({ price: 1, expiresAt: new Date(0) });
      await expect(service.redeem(fan, expired)).rejects.toThrow(
        'REWARD_EXPIRED',
      );
      await expect(service.redeem(fan, await createReward())).rejects.toThrow(
        'REWARD_NOT_FOUND',
      );
      for (const id of [2_147_483_648, -2_147_483_649, 0]) {
        await expect(service.redeem(fan, id)).rejects.toThrow(
          'REWARD_NOT_FOUND',
        );
      }
      expect(await balanceOf(fan)).toBe(99);
    },
    VPS_TIMEOUT_MS,
  );

  it(
    'mỗi mã chỉ trao được một lần, kể cả hai người bấm cùng lúc; tìm theo mã thấy fan',
    async () => {
      const fan = await createFan(100);
      const { redemption } = await service.redeem(fan, await activeReward());

      const results = await Promise.allSettled([
        service.deliver(redemption.code),
        service.deliver(redemption.code),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await expect(service.deliver(redemption.code)).rejects.toThrow(
        'REDEMPTION_ALREADY_DELIVERED',
      );
      await expect(service.deliver('GQ-KHONGCO')).rejects.toThrow(
        'REDEMPTION_NOT_FOUND',
      );
      const found = await service.listRedemptions({
        page: 1,
        limit: 20,
        code: redemption.code,
      });
      expect(found.total).toBe(1);
      expect(found.items[0].user.id).toBe(fan);
      expect(found.items[0].deliveredAt).not.toBeNull();
    },
    VPS_TIMEOUT_MS,
  );
});
