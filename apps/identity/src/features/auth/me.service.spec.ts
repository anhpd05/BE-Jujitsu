// Test với Postgres thật (database identity_test) vì điều cần kiểm là unique email và điều kiện của câu UPDATE.
// Không có DATABASE_URL (CI) thì bỏ qua. Dữ liệu để lại cho nhóm xem; mỗi lần chạy tạo fan mới.
import { NotFoundException } from '@nestjs/common';
import type { RedisClient } from '@org/configuration/redis.module';
import type { DataSource } from 'typeorm';
import { REDIS_KEYS } from '../../common/constants';
import { generateId } from '../../common/utils';
import { createIdentityDataSource } from '../../core/database/data-source';
import { Admin } from '../admins/entities/admin.entity';
import { User } from '../users/entities/user.entity';
import { MeService } from './me.service';

const TEST_DATABASE = 'identity_test';
const VPS_TIMEOUT_MS = 30_000;
const databaseUrl = process.env.DATABASE_URL ?? '';
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase(
  `Fan tự xóa tài khoản (Postgres thật, ${TEST_DATABASE})`,
  () => {
    const del = jest.fn();
    let dataSource: DataSource;
    let service: MeService;

    beforeAll(async () => {
      const url = new URL(databaseUrl);
      url.pathname = `/${TEST_DATABASE}`;
      dataSource = await createIdentityDataSource(url.toString()).initialize();
      service = new MeService(
        { del } as unknown as RedisClient,
        dataSource.getRepository(User),
        dataSource.getRepository(Admin),
      );
    }, VPS_TIMEOUT_MS);

    beforeEach(() => {
      del.mockReset().mockResolvedValue(1);
    });

    afterAll(async () => {
      await dataSource?.destroy();
    });

    async function createFan(
      email = `${generateId('us')}@test.local`,
      status: User['status'] = 'ACTIVE',
    ) {
      const id = generateId('us');
      await dataSource.getRepository(User).insert({
        id,
        email,
        passwordHash: 'khong-dang-nhap',
        fullName: 'Fan thử xóa tài khoản',
        phone: '0912345678',
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
        status,
      });
      return { id, email };
    }

    const readRow = (id: string) =>
      dataSource.getRepository(User).findOneOrFail({
        where: { id },
        withDeleted: true,
        select: {
          id: true,
          email: true,
          passwordHash: true,
          fullName: true,
          phone: true,
          avatarUrl: true,
          deletedAt: true,
        },
      });

    it(
      'xóa hết thông tin cá nhân, bỏ cache, email cũ đăng ký lại được',
      async () => {
        const fan = await createFan();

        await service.deleteUserAccount(fan.id);

        expect(await readRow(fan.id)).toMatchObject({
          email: `${fan.id}@deleted.invalid`,
          passwordHash: '!',
          fullName: 'Tài khoản đã xóa',
          phone: null,
          avatarUrl: null,
          deletedAt: expect.any(Date),
        });
        expect(del).toHaveBeenCalledWith(REDIS_KEYS.profile('user', fan.id));
        await expect(createFan(fan.email)).resolves.toBeDefined();
      },
      VPS_TIMEOUT_MS,
    );

    it(
      'xóa lần hai hoặc tài khoản đang bị khóa thì 404, không đổi dữ liệu',
      async () => {
        const deleted = await createFan();
        await service.deleteUserAccount(deleted.id);
        await expect(service.deleteUserAccount(deleted.id)).rejects.toThrow(
          NotFoundException,
        );

        const locked = await createFan(undefined, 'LOCKED');
        await expect(service.deleteUserAccount(locked.id)).rejects.toThrow(
          NotFoundException,
        );
        expect(await readRow(locked.id)).toMatchObject({
          email: locked.email,
          deletedAt: null,
        });
      },
      VPS_TIMEOUT_MS,
    );

    it(
      'Redis lỗi thì vẫn xóa xong, không báo lỗi cho fan',
      async () => {
        const fan = await createFan();
        del.mockRejectedValue(new Error('redis down'));

        await expect(
          service.deleteUserAccount(fan.id),
        ).resolves.toBeUndefined();
        expect((await readRow(fan.id)).deletedAt).not.toBeNull();
      },
      VPS_TIMEOUT_MS,
    );
  },
);
