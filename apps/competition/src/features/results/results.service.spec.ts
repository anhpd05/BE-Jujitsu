import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Category } from '../categories/entities/category.entity';
import type { Event } from '../events/entities/event.entity';
import type { Match } from '../matches/entities/match.entity';
import type { Registration } from '../registrations/entities/registration.entity';
import { ResultsService } from './results.service';

// Dựng ResultsService với Repository giả: `visible` là kết quả existsBy (giải đang hiện), giải không có hạng mục nào.
function createResultsService(visible: boolean) {
  const events = {
    existsBy: jest.fn(async () => visible),
    findOne: jest.fn(async () => ({ id: 15 })),
  };
  const categories = { find: jest.fn(async () => []) };
  const service = new ResultsService(
    events as unknown as Repository<Event>,
    categories as unknown as Repository<Category>,
    { find: jest.fn(async () => []) } as unknown as Repository<Match>,
    { find: jest.fn(async () => []) } as unknown as Repository<Registration>,
  );
  return { service, events };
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
