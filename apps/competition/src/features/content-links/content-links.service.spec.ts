import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Athlete } from '../athletes/entities/athlete.entity';
import type { Match } from '../matches/entities/match.entity';
import { ContentLinksService } from './content-links.service';

// Dựng ContentLinksService với Repository giả: `match` là trận tìm thấy, `matches` là danh sách đọc nhãn.
function createServiceWithMocks(
  options: {
    match?: unknown;
    matches?: unknown[];
    athleteExists?: boolean;
  } = {},
) {
  const athletes = {
    existsBy: jest.fn(async () => options.athleteExists ?? true),
  };
  const matches = {
    findOne: jest.fn(async () => options.match ?? null),
    find: jest.fn(async () => options.matches ?? []),
  };
  const service = new ContentLinksService(
    athletes as unknown as Repository<Athlete>,
    matches as unknown as Repository<Match>,
  );
  return { service, athletes, matches };
}

describe('ContentLinksService', () => {
  it('VĐV không có → 404; null là không gắn nên không hỏi DB', async () => {
    const { service, athletes } = createServiceWithMocks({
      athleteExists: false,
    });
    await expect(service.assertAthleteExists(1)).rejects.toThrow(
      new NotFoundException('ATHLETE_NOT_FOUND'),
    );
    athletes.existsBy.mockClear();
    await service.assertAthleteExists(null);
    expect(athletes.existsBy).not.toHaveBeenCalled();
  });

  it('trận không có → 404, khác giải → 400, chưa gắn giải → trả giải của trận', async () => {
    await expect(
      createServiceWithMocks().service.resolveMatchEvent(1, 41),
    ).rejects.toThrow(new NotFoundException('MATCH_NOT_FOUND'));
    const { service } = createServiceWithMocks({
      match: { id: 1, eventId: 41 },
    });
    await expect(service.resolveMatchEvent(1, 9)).rejects.toThrow(
      new BadRequestException('MATCH_EVENT_MISMATCH'),
    );
    await expect(service.resolveMatchEvent(1, null)).resolves.toBe(41);
  });

  it('nhãn trận: có số trận thì kèm số; không có id nào thì không hỏi DB', async () => {
    const { service, matches } = createServiceWithMocks({
      matches: [
        { id: 1, boutNumber: 12, category: { name: 'Nam 62kg' } },
        { id: 2, boutNumber: null, category: { name: 'Nữ 52kg' } },
      ],
    });
    expect(await service.findMatchLabels([1, 2, null, 1])).toEqual(
      new Map([
        [1, '#12 · Nam 62kg'],
        [2, 'Nữ 52kg'],
      ]),
    );
    matches.find.mockClear();
    expect((await service.findMatchLabels([null])).size).toBe(0);
    expect(matches.find).not.toHaveBeenCalled();
  });
});
