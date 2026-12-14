import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import { Event } from '../events/entities/event.entity';
import { EventReferee } from '../event-referees/entities/event-referee.entity';
import { MatchesService } from '../matches/matches.service';
import { getPlannedStartMinutes } from '../matches/matches.utils';
import type { IMatchView } from '../matches/types/matches.types';
import { Slot } from '../schedules/entities/slot.entity';
import { MatchSeat } from './entities/match-seat.entity';

// Khoảng thời gian một trọng tài đã có ghế ở một trận (phút từ 0 giờ).
export interface IBusyInterval {
  refereeId: number;
  startMinutes: number;
  endMinutes: number;
}

// Một ngày thi đấu của giải đã nạp đủ dữ liệu phân công: sàn, trận đã công bố theo hàng chờ, ghế và trọng tài của giải.
export interface IDayContext {
  event: Event;
  slots: Slot[];
  matchesBySlot: Map<number, IMatchView[]>;
  seatsByMatch: Map<number, MatchSeat[]>;
  eventReferees: Map<number, EventReferee>;
}

// Nạp dữ liệu phân công của một ngày; dùng chung cho màn xem và bốc thăm.
@Injectable()
export class AssignmentLoader {
  constructor(
    private readonly dataSource: DataSource,
    private readonly matchesService: MatchesService,
  ) {}

  // Nạp ngày `day` của giải; giải không có thì 404 EVENT_NOT_FOUND. Trận lấy từ lịch đã công bố (cột slot_id), không lấy
  // bảng xếp sàn nháp, nên giải chưa công bố thì mọi sàn đều trống.
  async load(
    eventId: number,
    day: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<IDayContext> {
    const event = await manager.findOneBy(Event, { id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const slots = (
      await manager.find(Slot, {
        where: { eventId, dayNumber: day },
        order: { displayOrder: 'ASC', id: 'ASC' },
      })
    ).filter((slot) => slot.dayNumber === day);
    const slotIds = slots.map((slot) => slot.id);
    const views = slotIds.length
      ? await this.matchesService.findMatchViews({
          eventId,
          slotId: In(slotIds),
          status: Not('BYE'),
        })
      : [];
    const matchesBySlot = new Map<number, IMatchView[]>(
      slotIds.map((id) => [id, []]),
    );
    for (const view of views) {
      if (view.match.slotId === null) continue;
      matchesBySlot.get(view.match.slotId)?.push(view);
    }
    for (const list of matchesBySlot.values()) {
      list.sort(
        (a, b) => (a.match.queuePosition ?? 0) - (b.match.queuePosition ?? 0),
      );
    }
    const matchIds = views.map((view) => view.match.id);
    const [seatRows, eventReferees] = await Promise.all([
      matchIds.length
        ? manager.find(MatchSeat, { where: { matchId: In(matchIds) } })
        : [],
      manager.find(EventReferee, {
        where: { eventId },
        relations: { referee: true },
        order: { createdAt: 'ASC', id: 'ASC' },
      }),
    ]);
    return {
      event,
      slots,
      matchesBySlot,
      seatsByMatch: groupBy(seatRows, (row) => row.matchId),
      eventReferees: new Map(eventReferees.map((item) => [item.id, item])),
    };
  }

  // Tìm một sàn theo id; không có thì 404 SLOT_NOT_FOUND.
  async findSlot(
    slotId: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Slot> {
    const slot = await manager.findOneBy(Slot, { id: slotId });
    if (!slot) throw new NotFoundException('SLOT_NOT_FOUND');
    return slot;
  }
}

// Gom danh sách theo khóa.
export function groupBy<T>(
  items: T[],
  keyOf: (item: T) => number,
): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const list = groups.get(keyOf(item)) ?? [];
    list.push(item);
    groups.set(keyOf(item), list);
  }
  return groups;
}

// Giờ bắt đầu và kết thúc dự kiến (phút từ 0 giờ) của trận trong sàn của nó.
export function getMatchTimes(
  slot: Slot,
  view: IMatchView,
): { start: number; end: number } {
  const start = getPlannedStartMinutes(slot, view.match.queuePosition ?? 0);
  return { start, end: start + slot.matchMinutes };
}

// Id CLB của các VĐV đang có mặt trong trận (góc chưa có người thì bỏ).
export function getAthleteClubIds(view: IMatchView): number[] {
  return [view.match.redRegistration, view.match.blueRegistration].flatMap(
    (registration) => (registration ? [registration.athlete.club.id] : []),
  );
}

// Khoảng bận của mọi người có ghế trong các trận của những sàn `slots`, trừ trận `exceptMatchId`.
export function collectBusy(
  context: IDayContext,
  slots: Slot[],
  exceptMatchId: number | null,
): IBusyInterval[] {
  const busy: IBusyInterval[] = [];
  for (const slot of slots) {
    for (const view of context.matchesBySlot.get(slot.id) ?? []) {
      if (view.match.id === exceptMatchId) continue;
      const { start, end } = getMatchTimes(slot, view);
      const holders = (context.seatsByMatch.get(view.match.id) ?? []).flatMap(
        (row) => (row.eventRefereeId === null ? [] : [row.eventRefereeId]),
      );
      for (const refereeId of holders) {
        busy.push({ refereeId, startMinutes: start, endMinutes: end });
      }
    }
  }
  return busy;
}

// Người này có đang bận (có vai ở trận khác) trong khoảng [start, end) không.
export function isBusyDuring(
  busy: IBusyInterval[],
  refereeId: number,
  start: number,
  end: number,
): boolean {
  return busy.some(
    (interval) =>
      interval.refereeId === refereeId &&
      interval.startMinutes < end &&
      start < interval.endMinutes,
  );
}
