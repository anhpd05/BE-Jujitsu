import { BadRequestException, NotFoundException } from '@nestjs/common';
import { type Model, Types } from 'mongoose';
import { BannersService } from './banners.service';
import type { Banner, BannerRecord } from './schemas/banner.schema';

const ids = [1, 2, 3].map(
  (n) => new Types.ObjectId(`65f0c0ffee000000000000b${n}`),
);

function banner(
  index: number,
  extra: Partial<BannerRecord> = {},
): BannerRecord {
  return {
    _id: ids[index],
    title: `Banner ${index + 1}`,
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/b.jpg',
    linkUrl: null,
    displayOrder: index,
    isActive: true,
    startsAt: null,
    endsAt: null,
    deletedAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...extra,
  };
}

// Dựng BannersService với Model Mongo giả: `ordered` là danh sách find() trả về, `current` là findOne() trả về.
function createServiceWithMocks(options: {
  ordered?: BannerRecord[];
  current?: BannerRecord | null;
  matchedCount?: number;
}) {
  const query = (result: unknown) => ({
    sort: jest.fn(() => ({ lean: async () => result })),
    lean: async () => result,
  });
  const banners = {
    find: jest.fn(() => query(options.ordered ?? [])),
    findOne: jest.fn(() => query(options.current ?? null)),
    create: jest.fn(async () => ({ _id: ids[2] })),
    updateOne: jest.fn(async () => ({
      matchedCount: options.matchedCount ?? 1,
    })),
    bulkWrite: jest.fn(async () => ({})),
  };
  const service = new BannersService(banners as unknown as Model<Banner>);
  return { service, banners };
}

describe('BannersService.listActiveBanners', () => {
  it('chỉ lấy banner đang bật, đã tới startsAt và chưa tới endsAt (null ở hai mốc là không giới hạn)', async () => {
    const { service, banners } = createServiceWithMocks({});
    const now = new Date('2027-03-10T00:00:00Z');
    await service.listActiveBanners(now);
    expect(banners.find).toHaveBeenCalledWith({
      deletedAt: null,
      isActive: true,
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
        { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
      ],
    });
  });
});

describe('BannersService.createBanner', () => {
  it('ends_at không sau starts_at thì 400 BANNER_INVALID_PERIOD, không ghi gì', async () => {
    const { service, banners } = createServiceWithMocks({});
    const at = new Date('2027-03-10T00:00:00Z');
    await expect(
      service.createBanner({
        title: 'A',
        imageUrl: 'https://x/a.jpg',
        startsAt: at,
        endsAt: at,
      }),
    ).rejects.toThrow(new BadRequestException('BANNER_INVALID_PERIOD'));
    expect(banners.create).not.toHaveBeenCalled();
  });

  it('chèn banner mới vào vị trí 1 rồi đánh lại thứ tự cả danh sách', async () => {
    const created = banner(2, { displayOrder: 0 });
    const { service, banners } = createServiceWithMocks({
      ordered: [banner(0), created, banner(1, { displayOrder: 1 })],
      current: created,
    });
    await service.createBanner({
      title: 'C',
      imageUrl: 'https://x/c.jpg',
      position: 1,
    });
    // Mới ở đầu (đã 0 nên không ghi), hai banner cũ lùi xuống 1 và 2.
    expect(banners.bulkWrite).toHaveBeenCalledWith([
      {
        updateOne: {
          filter: { _id: ids[0], deletedAt: null },
          update: { $set: { displayOrder: 1 } },
        },
      },
      {
        updateOne: {
          filter: { _id: ids[1], deletedAt: null },
          update: { $set: { displayOrder: 2 } },
        },
      },
    ]);
  });
});

describe('BannersService.updateBanner', () => {
  it('body rỗng thì 400 EMPTY_UPDATE', async () => {
    const { service } = createServiceWithMocks({ current: banner(0) });
    await expect(service.updateBanner(ids[0].toString(), {})).rejects.toThrow(
      new BadRequestException('EMPTY_UPDATE'),
    );
  });

  it('chỉ đổi ends_at về trước starts_at đang lưu thì 400 BANNER_INVALID_PERIOD', async () => {
    const { service, banners } = createServiceWithMocks({
      current: banner(0, { startsAt: new Date('2027-03-10T00:00:00Z') }),
    });
    await expect(
      service.updateBanner(ids[0].toString(), {
        endsAt: new Date('2027-03-01T00:00:00Z'),
      }),
    ).rejects.toThrow(new BadRequestException('BANNER_INVALID_PERIOD'));
    expect(banners.updateOne).not.toHaveBeenCalled();
  });

  it('không có banner thì 404 BANNER_NOT_FOUND', async () => {
    const { service } = createServiceWithMocks({ current: null });
    await expect(
      service.updateBanner(ids[0].toString(), { isActive: false }),
    ).rejects.toThrow(new NotFoundException('BANNER_NOT_FOUND'));
  });

  it('chỉ gửi position thì không ghi trường nào, chỉ đổi thứ tự', async () => {
    const { service, banners } = createServiceWithMocks({
      ordered: [banner(0), banner(1), banner(2)],
      current: banner(0),
    });
    await service.updateBanner(ids[0].toString(), { position: 3 });
    expect(banners.updateOne).not.toHaveBeenCalled();
    expect(banners.bulkWrite).toHaveBeenCalledWith([
      expect.objectContaining({
        updateOne: expect.objectContaining({
          filter: { _id: ids[1], deletedAt: null },
        }),
      }),
      expect.objectContaining({
        updateOne: expect.objectContaining({
          filter: { _id: ids[2], deletedAt: null },
        }),
      }),
      expect.objectContaining({
        updateOne: expect.objectContaining({
          filter: { _id: ids[0], deletedAt: null },
          update: { $set: { displayOrder: 2 } },
        }),
      }),
    ]);
  });
});

describe('BannersService.deleteBanner', () => {
  it('không có banner thì 404 BANNER_NOT_FOUND', async () => {
    const { service } = createServiceWithMocks({ matchedCount: 0 });
    await expect(service.deleteBanner(ids[0].toString())).rejects.toThrow(
      new NotFoundException('BANNER_NOT_FOUND'),
    );
  });
});
