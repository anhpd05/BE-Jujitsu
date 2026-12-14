import { randomInt } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import {
  formatMinutesAsTime,
  getPlannedStartMinutes,
} from '../matches/matches.utils';
import type { IMatchView } from '../matches/types/matches.types';
import { Slot } from '../schedules/entities/slot.entity';
import {
  AssignmentLoader,
  collectBusy,
  getAthleteClubIds,
  getMatchTimes,
  type IDayContext,
  isBusyDuring,
} from './assignment-loader';
import { MatchSeat } from './entities/match-seat.entity';
import { DEFAULT_CREW_RULES } from './rules/crew-rules';
import { DrawPoolTooSmallError, drawJudges } from './rules/judge-draw';
import type {
  IAssignMatchView,
  IAssignmentView,
  IAssignSlotView,
  IDrawView,
  ISeatView,
} from './types/referee-assignment-views.types';
import {
  type ICrewMatch,
  SEAT_ROLES,
  type SeatRole,
} from './types/referee-assignments.types';

// Phân công trọng tài theo kiểu mma: xem ghế của từng trận trong ngày và bốc thăm tại trận (BTC chọn trọng tài đài, hệ
// thống bốc ba giám định từ các trọng tài của giải rồi ghi cả bốn ghế).
@Injectable()
export class RefereeAssignmentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly loader: AssignmentLoader,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
    @InjectRepository(MatchSeat) private readonly seats: Repository<MatchSeat>,
  ) {}

  // Màn phân công của một ngày: sàn, trận kèm bốn ghế, tổng ghế của cả giải. Giải chưa công bố lịch hoặc chưa có trọng
  // tài thì `blocked` nói lý do. Giải không có thì 404 EVENT_NOT_FOUND.
  async getAssignment(eventId: number, day: number): Promise<IAssignmentView> {
    const context = await this.loader.load(eventId, day);
    const dayRows = await this.dataSource.manager.find(Slot, {
      where: { eventId },
      select: { id: true, dayNumber: true, date: true },
      order: { dayNumber: 'ASC' },
    });
    const days: { day: number; date: string }[] = [];
    for (const row of dayRows) {
      if (!days.some((item) => item.day === row.dayNumber)) {
        days.push({ day: row.dayNumber, date: row.date });
      }
    }
    const published = context.event.schedulePublishedAt !== null;
    const blocked = !published
      ? 'no-schedule'
      : context.eventReferees.size === 0
        ? 'no-referees'
        : null;
    const [matchCount, filled] = await Promise.all([
      this.matches.count({
        where: { eventId, slotId: Not(IsNull()), status: Not('BYE') },
      }),
      this.seats.count({
        where: { match: { eventId }, eventRefereeId: Not(IsNull()) },
      }),
    ]);
    return {
      blocked,
      publishedAt: context.event.schedulePublishedAt,
      days,
      slots: context.slots.map((slot) => toSlotView(context, slot)),
      totals: { seats: matchCount * SEAT_ROLES.length, filled },
    };
  }

  // Bốc thăm ba giám định cho một trận chưa đấu rồi ghi luôn bốn ghế (trọng tài đài do BTC chọn + J1, J2, J3); bốc lại thì
  // ghi đè. Trận chưa công bố → 409 MATCH_NOT_PUBLISHED, đã/đang đấu → 409 MATCH_LOCKED, trọng tài đài không thuộc giải →
  // 409 REFEREE_NOT_IN_EVENT, đang bận trận khác cùng giờ → 409 REFEREE_BUSY, ít hơn 3 người bốc được → 409
  // DRAW_POOL_TOO_SMALL.
  async drawAtMatch(matchId: number, refereeId: number): Promise<IDrawView> {
    return this.dataSource.transaction(async (manager) => {
      // Bước 1: khóa dòng giải rồi nạp trận; mọi lần ghi ghế đi qua khóa này nên hai người bốc cùng lúc không đè nhau.
      const match = await manager.findOneBy(Match, { id: matchId });
      if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
      await lockEvent(manager, match.eventId);
      if (match.slotId === null) throw new ConflictException('MATCH_NOT_PUBLISHED');
      if (match.status !== 'SCHEDULED') throw new ConflictException('MATCH_LOCKED');
      const slot = await this.loader.findSlot(match.slotId, manager);
      const context = await this.loader.load(match.eventId, slot.dayNumber, manager);
      const queue = context.matchesBySlot.get(slot.id) ?? [];
      const targetIndex = queue.findIndex((view) => view.match.id === matchId);
      if (targetIndex === -1) throw new ConflictException('MATCH_NOT_PUBLISHED');
      const target = queue[targetIndex];
      if (!context.eventReferees.has(refereeId)) {
        throw new ConflictException('REFEREE_NOT_IN_EVENT');
      }

      // Bước 2: ứng viên là mọi trọng tài của giải trừ trọng tài đài và người đang có ghế ở trận khác trùng giờ (ghế cũ của
      // chính trận này không tính vì sắp bị ghi đè).
      const { start, end } = getMatchTimes(slot, target);
      const busy = collectBusy(context, context.slots, matchId);
      if (isBusyDuring(busy, refereeId, start, end)) {
        throw new ConflictException('REFEREE_BUSY');
      }
      const judgeLoad = new Map<number, number>();
      for (const [seatMatchId, rows] of context.seatsByMatch) {
        if (seatMatchId === matchId) continue;
        for (const row of rows) {
          if (row.role === 'REF' || row.eventRefereeId === null) continue;
          judgeLoad.set(row.eventRefereeId, (judgeLoad.get(row.eventRefereeId) ?? 0) + 1);
        }
      }
      const candidates = [...context.eventReferees.values()].flatMap((item) =>
        item.id === refereeId || isBusyDuring(busy, item.id, start, end)
          ? []
          : [
              {
                refereeId: item.id,
                unitId: item.clubId,
                isNeutral: item.isNeutral,
                judgeLoad: judgeLoad.get(item.id) ?? 0,
              },
            ],
      );
      const sequence: ICrewMatch[] = queue.map((view) => ({
        matchId: view.match.id,
        members:
          view.match.id === matchId
            ? []
            : (context.seatsByMatch.get(view.match.id) ?? []).flatMap((row) =>
                row.eventRefereeId === null
                  ? []
                  : [{ refereeId: row.eventRefereeId, seat: row.role }],
              ),
      }));

      // Bước 3: bốc rồi ghi bốn ghế.
      let drawn: ReturnType<typeof drawJudges>;
      try {
        drawn = drawJudges({
          sequence,
          targetIndex,
          refereeId,
          candidates,
          athleteUnitIds: getAthleteClubIds(target),
          rules: DEFAULT_CREW_RULES,
          randomIndex: (bound) => randomInt(bound),
        });
      } catch (error) {
        if (error instanceof DrawPoolTooSmallError) {
          throw new ConflictException('DRAW_POOL_TOO_SMALL');
        }
        throw error;
      }
      const judges = { J1: drawn.judges[0], J2: drawn.judges[1], J3: drawn.judges[2] };
      await writeSeat(manager, matchId, 'REF', refereeId);
      for (const role of ['J1', 'J2', 'J3'] as const) {
        await writeSeat(manager, matchId, role, judges[role]);
      }
      return {
        matchId,
        refereeId,
        judges,
        chances: [...drawn.chances].map(([id, chance]) => ({ refereeId: id, chance })),
        saved: true,
      };
    });
  }
}

// Khóa dòng giải (việc đầu tiên của mọi thao tác ghi phân công); không có thì 404, đã kết thúc thì 409 EVENT_ENDED.
async function lockEvent(manager: EntityManager, eventId: number): Promise<void> {
  const event = await manager.findOne(Event, {
    where: { id: eventId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
  if (event.status === 'ENDED') throw new ConflictException('EVENT_ENDED');
}

// Ghi một ghế do bốc thăm: ghế đã có dòng thì sửa người ngồi, chưa có thì tạo dòng mới.
async function writeSeat(
  manager: EntityManager,
  matchId: number,
  role: SeatRole,
  eventRefereeId: number,
): Promise<void> {
  const existing = await manager.findOneBy(MatchSeat, { matchId, role });
  if (existing) {
    await manager.update(MatchSeat, { id: existing.id }, { eventRefereeId, source: 'AUTO' });
    return;
  }
  await manager.save(
    manager.create(MatchSeat, { matchId, role, eventRefereeId, source: 'AUTO' }),
  );
}

// Một sàn trên màn phân công: giờ bắt đầu và kết thúc dự kiến và các trận.
function toSlotView(context: IDayContext, slot: Slot): IAssignSlotView {
  const queue = context.matchesBySlot.get(slot.id) ?? [];
  const last = queue.at(-1);
  const endMinutes = last
    ? getMatchTimes(slot, last).end
    : getPlannedStartMinutes(slot, 0);
  return {
    id: slot.id,
    name: slot.name,
    day: slot.dayNumber,
    startTime: slot.startTime.slice(0, 5),
    endTime: formatMinutesAsTime(endMinutes),
    matches: queue.map((view) => toMatchView(context, view)),
  };
}

// Một trận trên màn phân công: bốn ghế (ghế chưa có dòng là ghế trống).
function toMatchView(context: IDayContext, view: IMatchView): IAssignMatchView {
  const seatRows = context.seatsByMatch.get(view.match.id) ?? [];
  const seatOf = (role: SeatRole): ISeatView => {
    const row = seatRows.find((item) => item.role === role);
    return {
      refereeId: row?.eventRefereeId ?? null,
      source: row?.source ?? 'MANUAL',
    };
  };
  return {
    view,
    isLocked: view.match.status !== 'SCHEDULED',
    athleteClubIds: getAthleteClubIds(view),
    seats: {
      J1: seatOf('J1'),
      J2: seatOf('J2'),
      J3: seatOf('J3'),
      REF: seatOf('REF'),
    },
  };
}
