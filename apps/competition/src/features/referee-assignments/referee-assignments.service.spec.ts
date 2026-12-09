import { ConflictException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { EventReferee } from '../event-referees/entities/event-referee.entity';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import type { IMatchView } from '../matches/types/matches.types';
import type { Slot } from '../schedules/entities/slot.entity';
import type { AssignmentLoader, IDayContext } from './assignment-loader';
import { MatchSeat } from './entities/match-seat.entity';
import { RefereeAssignmentsService } from './referee-assignments.service';

const SLOT = {
  id: 1,
  dayNumber: 1,
  startTime: '09:00',
  delayMinutes: 0,
  matchMinutes: 10,
  restMinutes: 0,
} as Slot;

// Trận giả của sàn 1 ở vị trí `position` trong hàng chờ (mỗi trận 10 phút từ 09:00).
function buildView(id: number, position: number, status = 'SCHEDULED'): IMatchView {
  return {
    match: {
      id,
      eventId: 7,
      slotId: 1,
      status,
      queuePosition: position,
      redRegistration: null,
      blueRegistration: null,
    },
  } as unknown as IMatchView;
}

// Trọng tài của giải giả: id, đơn vị (null = chưa có), trung lập hay không.
function buildReferee(id: number, clubId: number | null): EventReferee {
  return { id, clubId, isNeutral: false } as EventReferee;
}

// Dựng service với DataSource/loader giả. `seatsByMatch` là ghế đã có; mỗi lần ghi ghế được gom vào `written`.
function createServiceWithMocks(options: {
  matchStatus?: string;
  referees: number[];
  seatsByMatch?: Map<number, { role: string; eventRefereeId: number | null }[]>;
}) {
  const written: { role: string; eventRefereeId: number }[] = [];
  const views = [buildView(10, 0, options.matchStatus), buildView(11, 1)];
  const context = {
    slots: [SLOT],
    matchesBySlot: new Map([[1, views]]),
    seatsByMatch: options.seatsByMatch ?? new Map(),
    eventReferees: new Map(options.referees.map((id) => [id, buildReferee(id, null)])),
  } as unknown as IDayContext;
  const manager = {
    findOneBy: jest.fn(async (entity: unknown) =>
      entity === Match
        ? ({ id: 10, eventId: 7, slotId: 1, status: options.matchStatus ?? 'SCHEDULED' } as Match)
        : null,
    ),
    findOne: jest.fn(async (entity: unknown) =>
      entity === Event ? ({ id: 7, status: 'ONGOING' } as unknown as Event) : null,
    ),
    create: jest.fn((_entity: unknown, fields: object) => fields),
    save: jest.fn(async (row: { role: string; eventRefereeId: number }) => {
      written.push(row);
      return row;
    }),
    update: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => Promise<unknown>) => work(manager)),
  };
  const loader = {
    findSlot: jest.fn(async () => SLOT),
    load: jest.fn(async () => context),
  };
  const service = new RefereeAssignmentsService(
    dataSource as unknown as DataSource,
    loader as unknown as AssignmentLoader,
    {} as Repository<Match>,
    {} as Repository<MatchSeat>,
  );
  return { service, written };
}

describe('RefereeAssignmentsService.drawAtMatch', () => {
  it('bốc ba giám định khác nhau, khác trọng tài đài, và ghi đủ bốn ghế', async () => {
    const { service, written } = createServiceWithMocks({ referees: [1, 2, 3, 4, 5] });
    const drawn = await service.drawAtMatch(10, 1);
    const judges = Object.values(drawn.judges);
    expect(new Set(judges).size).toBe(3);
    expect(judges).not.toContain(1);
    expect(drawn.saved).toBe(true);
    expect(written.map((row) => row.role).sort()).toEqual(['J1', 'J2', 'J3', 'REF']);
    expect(written.find((row) => row.role === 'REF')?.eventRefereeId).toBe(1);
  });

  it('người có ghế ở trận kế của cùng sàn (khác giờ) vẫn bốc được', async () => {
    const { service } = createServiceWithMocks({
      referees: [1, 2, 3, 4],
      seatsByMatch: new Map([[11, [{ role: 'J1', eventRefereeId: 2 }]]]),
    });
    const drawn = await service.drawAtMatch(10, 1);
    expect(Object.values(drawn.judges).sort()).toEqual([2, 3, 4]);
  });

  it('trọng tài đài không thuộc giải → REFEREE_NOT_IN_EVENT', async () => {
    const { service } = createServiceWithMocks({ referees: [1, 2, 3, 4] });
    await expect(service.drawAtMatch(10, 99)).rejects.toThrow(
      new ConflictException('REFEREE_NOT_IN_EVENT'),
    );
  });

  it('chỉ còn 2 người ngoài trọng tài đài → DRAW_POOL_TOO_SMALL', async () => {
    const { service, written } = createServiceWithMocks({ referees: [1, 2, 3] });
    await expect(service.drawAtMatch(10, 1)).rejects.toThrow(
      new ConflictException('DRAW_POOL_TOO_SMALL'),
    );
    expect(written).toHaveLength(0);
  });

  it('trận đã đấu → MATCH_LOCKED, không ghi gì', async () => {
    const { service, written } = createServiceWithMocks({
      matchStatus: 'FINISHED',
      referees: [1, 2, 3, 4, 5],
    });
    await expect(service.drawAtMatch(10, 1)).rejects.toThrow(
      new ConflictException('MATCH_LOCKED'),
    );
    expect(written).toHaveLength(0);
  });
});
