import { NotFoundException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { Category } from '../categories/entities/category.entity';
import type { MatchesService } from '../matches/matches.service';
import type { Registration } from '../registrations/entities/registration.entity';
import { BracketsService } from './brackets.service';

// Dựng BracketsService với Repository giả; `category` là hạng mục findOne trả (null = không có). getBracket được thay
// bằng hàm giả để chỉ kiểm phần lọc của trang công khai.
function createBracketsService(category: Partial<Category> | null) {
  const categories = { findOne: jest.fn(async () => category) };
  const service = new BracketsService(
    {} as DataSource,
    categories as unknown as Repository<Category>,
    {} as Repository<Registration>,
    {} as MatchesService,
  );
  const view = { category } as Awaited<
    ReturnType<BracketsService['getBracket']>
  >;
  const getBracket = jest.spyOn(service, 'getBracket').mockResolvedValue(view);
  return { service, getBracket, view };
}

const publicEvent = { isPublic: true } as Category['event'];
const hiddenEvent = { isPublic: false } as Category['event'];

describe('BracketsService.getPublicBracket', () => {
  it('trả sơ đồ đã công bố của giải đang hiện', async () => {
    const { service, getBracket, view } = createBracketsService({
      id: 55,
      bracketState: 'PUBLISHED',
      event: publicEvent,
    });
    await expect(service.getPublicBracket(55)).resolves.toBe(view);
    expect(getBracket).toHaveBeenCalledWith(55);
  });

  it.each(['NONE', 'DRAFT'] as const)(
    'sơ đồ %s thì null, không lộ bản nháp',
    async (state) => {
      const { service, getBracket } = createBracketsService({
        id: 55,
        bracketState: state,
        event: publicEvent,
      });
      await expect(service.getPublicBracket(55)).resolves.toBeNull();
      expect(getBracket).not.toHaveBeenCalled();
    },
  );

  it('giải đang ẩn thì null', async () => {
    const { service } = createBracketsService({
      id: 55,
      bracketState: 'PUBLISHED',
      event: hiddenEvent,
    });
    await expect(service.getPublicBracket(55)).resolves.toBeNull();
  });

  it('hạng mục không có thì 404 CATEGORY_NOT_FOUND', async () => {
    const { service } = createBracketsService(null);
    await expect(service.getPublicBracket(55)).rejects.toThrow(
      new NotFoundException('CATEGORY_NOT_FOUND'),
    );
  });
});
