import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Category } from '../categories/entities/category.entity';
import type { Event } from '../events/entities/event.entity';
import type { Match } from '../matches/entities/match.entity';
import type { Registration } from '../registrations/entities/registration.entity';
import type { MedalAdjustment } from './entities/medal-adjustment.entity';
import { ResultsService } from './results.service';

// Dựng ResultsService với Repository giả: `visible` là kết quả existsBy (giải đang hiện), giải không có hạng mục nào.
// `category` là hạng mục findOneBy trả, `inCategory` là số hồ sơ thuộc hạng mục mà countBy trả.
function createResultsService(
  visible: boolean,
  category: Partial<Category> | null = null,
  inCategory = 0,
) {
  const events = {
    existsBy: jest.fn(async () => visible),
    findOne: jest.fn(async () => ({ id: 15 })),
  };
  const categories = {
    find: jest.fn(async () => []),
    findOneBy: jest.fn(async () => category),
    existsBy: jest.fn(async () => category !== null),
  };
  const manager = { delete: jest.fn(), insert: jest.fn() };
  const adjustments = {
    find: jest.fn(async () => [] as MedalAdjustment[]),
    manager: {
      transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
        work(manager),
      ),
    },
  };
  const service = new ResultsService(
    events as unknown as Repository<Event>,
    categories as unknown as Repository<Category>,
    { find: jest.fn(async () => []) } as unknown as Repository<Match>,
    {
      find: jest.fn(async () => []),
      countBy: jest.fn(async () => inCategory),
    } as unknown as Repository<Registration>,
    adjustments as unknown as Repository<MedalAdjustment>,
  );
  return { service, events, adjustments, manager };
}

describe('ResultsService.getPublicResults', () => {
  it('trả kết quả của giải đang hiện', async () => {
    const { service, events } = createResultsService(true);
    const results = await service.getPublicResults(15);
    expect(events.existsBy).toHaveBeenCalledWith({ id: 15, isPublic: true });
    expect(results.categoryCount).toBe(0);
    expect(results.podiums).toEqual([]);
  });

  it('giải ẩn hoặc không có thì 404 EVENT_NOT_FOUND', async () => {
    const { service } = createResultsService(false);
    await expect(service.getPublicResults(15)).rejects.toThrow(
      new NotFoundException('EVENT_NOT_FOUND'),
    );
  });
});

describe('ResultsService.saveMedalAdjustments', () => {
  const row = (registrationId: number, over = {}) => ({
    registrationId,
    eligible: true,
    btcPoints: null as number | null,
    decision: null,
    ...over,
  });

  it('ghi đè: xóa dòng cũ, chỉ ghi dòng khác mặc định', async () => {
    const { service, manager } = createResultsService(
      true,
      { id: 7, bracketType: 'SINGLE_ELIMINATION' },
      2,
    );
    await service.saveMedalAdjustments(7, [
      row(11),
      row(12, { eligible: false }),
    ]);
    expect(manager.delete).toHaveBeenCalledWith(expect.anything(), {
      categoryId: 7,
    });
    expect(manager.insert).toHaveBeenCalledWith(expect.anything(), [
      { categoryId: 7, ...row(12, { eligible: false }) },
    ]);
  });

  it('hạng mục không có thì 404 CATEGORY_NOT_FOUND', async () => {
    const { service } = createResultsService(true);
    await expect(service.saveMedalAdjustments(7, [])).rejects.toThrow(
      new NotFoundException('CATEGORY_NOT_FOUND'),
    );
  });

  it('hồ sơ không thuộc hạng mục hoặc trùng hồ sơ thì 400', async () => {
    const cat = { id: 7, bracketType: 'SINGLE_ELIMINATION' } as const;
    await expect(
      createResultsService(true, cat, 1).service.saveMedalAdjustments(7, [
        row(11),
        row(99),
      ]),
    ).rejects.toThrow(new BadRequestException('REGISTRATION_NOT_IN_CATEGORY'));
    await expect(
      createResultsService(true, cat, 2).service.saveMedalAdjustments(7, [
        row(11),
        row(11),
      ]),
    ).rejects.toThrow(new BadRequestException('DUPLICATE_REGISTRATION'));
  });

  it('vòng tròn nhập điểm BTC thiếu người được xét thì 400 BTC_POINTS_INCOMPLETE', async () => {
    const { service, manager } = createResultsService(
      true,
      { id: 9, bracketType: 'ROUND_ROBIN' },
      3,
    );
    await expect(
      service.saveMedalAdjustments(9, [
        row(11, { btcPoints: 5 }),
        row(12),
        row(13, { eligible: false }),
      ]),
    ).rejects.toThrow(new BadRequestException('BTC_POINTS_INCOMPLETE'));
    expect(manager.delete).not.toHaveBeenCalled();
  });
});
