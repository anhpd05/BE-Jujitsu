import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Club } from '../clubs/entities/club.entity';
import type { Event } from '../events/entities/event.entity';
import type { Referee } from '../referees/entities/referee.entity';
import type { EventReferee } from './entities/event-referee.entity';
import { EventRefereesService } from './event-referees.service';

// Hồ sơ trọng tài giả có đơn vị (club) hoặc không (club = null).
function buildReferee(
  id: number,
  club: Partial<Club> | null,
): Partial<Referee> {
  return {
    id,
    fullName: `Trọng tài ${id}`,
    level: 'Quốc gia',
    nationality: 'Việt Nam',
    birthYear: 1985,
    clubId: club ? (club.id ?? null) : null,
    club: club as Club | null,
  };
}

// Dựng EventRefereesService với Repository giả: `eventExists` (giải có tồn tại), `profiles` (hồ sơ theo id), `inEvent`
// (id hồ sơ đã nằm trong giải này), `busyElsewhere` (id hồ sơ đang ở giải khác chưa kết thúc).
function createServiceWithMocks(options: {
  eventExists?: boolean;
  profiles: Record<number, Partial<Referee>>;
  inEvent?: number[];
  busyElsewhere?: number[];
}) {
  const savedRows: Partial<EventReferee>[] = [];
  let nextId = 100;
  const eventReferees = {
    existsBy: jest.fn(
      async (where: { eventId: number; refereeId: number }) =>
        (options.inEvent ?? []).includes(where.refereeId) ||
        savedRows.some((row) => row.refereeId === where.refereeId),
    ),
    create: jest.fn((fields: Partial<EventReferee>) => fields),
    save: jest.fn(async (fields: Partial<EventReferee>) => {
      const row = { ...fields, id: nextId++ };
      savedRows.push(row);
      return row;
    }),
    createQueryBuilder: jest.fn(() => {
      let refereeId = 0;
      const query: Record<string, jest.Mock> = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn((_sql: string, params: { refereeId: number }) => {
          refereeId = params.refereeId;
          return query;
        }),
        andWhere: jest.fn().mockReturnThis(),
        getExists: jest.fn(async () =>
          (options.busyElsewhere ?? []).includes(refereeId),
        ),
      };
      return query;
    }),
  };
  const referees = {
    findOne: jest.fn(
      async (args: { where: { id: number } }) =>
        options.profiles[args.where.id] ?? null,
    ),
    findOneBy: jest.fn(
      async (where: { id: number }) => options.profiles[where.id] ?? null,
    ),
  };
  const events = {
    existsBy: jest.fn(async () => options.eventExists ?? true),
  };
  const service = new EventRefereesService(
    eventReferees as unknown as Repository<EventReferee>,
    referees as unknown as Repository<Referee>,
    events as unknown as Repository<Event>,
    {} as Repository<Club>,
  );
  return { service, savedRows };
}

const CLUB = { id: 3, name: 'CLB Hà Nội', shortName: 'HNI' };

describe('EventRefereesService.addReferees', () => {
  it('giải không có → 404 EVENT_NOT_FOUND', async () => {
    const { service } = createServiceWithMocks({
      eventExists: false,
      profiles: {},
    });
    await expect(
      service.addReferees(9, [{ refereeId: 1, isNeutral: false, note: '' }]),
    ).rejects.toThrow(NotFoundException);
  });

  it('hồ sơ hợp lệ → thêm và chụp tên, đơn vị của hồ sơ lúc này', async () => {
    const { service, savedRows } = createServiceWithMocks({
      profiles: { 1: buildReferee(1, CLUB) },
    });
    const result = await service.addReferees(9, [
      { refereeId: 1, isNeutral: true, note: 'Trực ngày 2' },
    ]);
    expect(result.failed).toEqual([]);
    expect(result.added).toEqual([{ id: 100, name: 'Trọng tài 1' }]);
    expect(savedRows[0]).toMatchObject({
      eventId: 9,
      refereeId: 1,
      fullName: 'Trọng tài 1',
      clubId: 3,
      clubName: 'CLB Hà Nội',
      clubShortName: 'HNI',
      isNeutral: true,
      note: 'Trực ngày 2',
    });
  });

  it('mỗi hồ sơ xử lý riêng: lỗi hồ sơ này không chặn hồ sơ khác', async () => {
    const { service } = createServiceWithMocks({
      profiles: {
        1: buildReferee(1, CLUB),
        2: buildReferee(2, null),
        3: buildReferee(3, CLUB),
        4: buildReferee(4, CLUB),
      },
      inEvent: [3],
      busyElsewhere: [4],
    });
    const result = await service.addReferees(9, [
      { refereeId: 1, isNeutral: false, note: '' },
      { refereeId: 2, isNeutral: false, note: '' },
      { refereeId: 3, isNeutral: false, note: '' },
      { refereeId: 4, isNeutral: false, note: '' },
      { refereeId: 99, isNeutral: false, note: '' },
    ]);
    expect(result.added.map((row) => row.name)).toEqual(['Trọng tài 1']);
    expect(result.failed).toEqual([
      { refereeId: 2, name: 'Trọng tài 2', error: 'REFEREE_NO_CLUB' },
      { refereeId: 3, name: 'Trọng tài 3', error: 'REFEREE_ALREADY_IN_EVENT' },
      { refereeId: 4, name: 'Trọng tài 4', error: 'REFEREE_BUSY_ELSEWHERE' },
      { refereeId: 99, name: '', error: 'REFEREE_NOT_FOUND' },
    ]);
  });

  it('hai pick cùng hồ sơ trong một request → pick sau báo đã có trong giải', async () => {
    const { service } = createServiceWithMocks({
      profiles: { 1: buildReferee(1, CLUB) },
    });
    const result = await service.addReferees(9, [
      { refereeId: 1, isNeutral: false, note: '' },
      { refereeId: 1, isNeutral: false, note: '' },
    ]);
    expect(result.added).toHaveLength(1);
    expect(result.failed).toEqual([
      { refereeId: 1, name: 'Trọng tài 1', error: 'REFEREE_ALREADY_IN_EVENT' },
    ]);
  });
});
