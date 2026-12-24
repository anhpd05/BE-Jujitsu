import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import type { IDayPackage } from '@org/messaging/scoring-competition.contract';
import { isCalendarDate } from '../../common/validators';
import { compareCategories } from '../categories/category-order';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchesService } from '../matches/matches.service';
import {
  formatRoundLabel,
  toDayPackageRow,
  toPublicScheduleRow,
} from '../matches/matches.utils';
import type { PublishScheduleDto } from './dto/publish-schedule.dto';
import { Slot } from './entities/slot.entity';
import {
  assertStartedSlotsUnchanged,
  buildDayPackage,
  buildPublicSchedule,
  buildScheduleWarnings,
  numberPublishedBouts,
  selectMatchesToPublish,
} from './schedules.utils';
import type {
  IPublicSchedule,
  IPublishResult,
  IScheduleBoard,
  IScheduleView,
  IStoredSlot,
} from './types/schedules.types';

// Lịch thi đấu của giải: bảng xếp sàn nháp (sàn sửa trực tiếp, hàng chờ ghi vào cột nháp của trận), công bố một ngày
// hoặc cả giải (chép nháp sang cột đã công bố, đánh lại số trận). Ghi chạy trong transaction, việc đầu tiên là khóa dòng
// giải (thứ tự khóa chung của app).
@Injectable()
export class SchedulesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Slot) private readonly slots: Repository<Slot>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    private readonly matchesService: MatchesService,
  ) {}

  // Bảng xếp sàn: ngày, sàn theo ngày rồi thứ tự hiển thị, hàng chờ nháp của từng sàn; giải không có thì 404.
  async getSchedule(eventId: number): Promise<IScheduleView> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const [slots, drafts] = await Promise.all([
      this.slots.find({
        where: { eventId },
        order: { dayNumber: 'ASC', displayOrder: 'ASC', id: 'ASC' },
      }),
      this.matches.find({
        where: { eventId, draftSlotId: Not(IsNull()) },
        select: { id: true, draftSlotId: true, draftQueuePosition: true },
        order: { draftQueuePosition: 'ASC' },
      }),
    ]);
    const queues = groupIds(drafts, (match) => match.draftSlotId);
    return {
      days: listSlotDays(slots),
      slots: slots.map((slot) => ({ slot, queue: queues.get(slot.id) ?? [] })),
      publishedAt: event.schedulePublishedAt,
    };
  }

  // Các ngày thi đấu (ngày, ngày lịch) lấy từ sàn của giải; giải không có thì 404.
  async listDays(eventId: number): Promise<{ day: number; date: string }[]> {
    const exists = await this.events.existsBy({ id: eventId });
    if (!exists) throw new NotFoundException('EVENT_NOT_FOUND');
    const slots = await this.slots.find({
      where: { eventId },
      select: { id: true, dayNumber: true, date: true },
      order: { dayNumber: 'ASC' },
    });
    return listSlotDays(slots);
  }

  // Gói dữ liệu một ngày cho scoring (TCP day-package.get), chỉ lấy lịch đã công bố. Giải không có → 404
  // EVENT_NOT_FOUND; ngày trống do buildDayPackage báo lỗi.
  async getDayPackage(eventId: number, day: number): Promise<IDayPackage> {
    // Bước 1: giải phải tồn tại, không thì 404.
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    // Bước 2: lấy sàn của giải, rồi các trận đã công bố trên sàn của ngày `day` (cột slot_id, không phải cột nháp).
    const slots = await this.slots.find({ where: { eventId } });
    const daySlotIds = slots
      .filter((slot) => slot.dayNumber === day)
      .map((slot) => slot.id);
    const views = daySlotIds.length
      ? await this.matchesService.findMatchViews({
          eventId,
          slotId: In(daySlotIds),
        })
      : [];
    // Bước 3: dựng gói (xếp sàn, xếp trận theo hàng chờ, báo lỗi khi ngày trống).
    return buildDayPackage({
      event,
      day,
      slots,
      rows: views.map(toDayPackageRow),
    });
  }

  // Lịch đã công bố của giải cho trang công khai (không cần đăng nhập). Giải ẩn hoặc không có → 404 EVENT_NOT_FOUND.
  async getPublicSchedule(eventId: number): Promise<IPublicSchedule> {
    // Bước 1: chỉ giải đang hiện; giải ẩn trả 404 như giải không có, không lộ giải ẩn có tồn tại.
    const event = await this.events.findOneBy({ id: eventId, isPublic: true });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    // Bước 2: giải chưa công bố lần nào thì trả khung trống, khỏi đọc sàn và trận.
    if (event.schedulePublishedAt === null) {
      return buildPublicSchedule({ event, slots: [], rows: [] });
    }
    // Bước 3: lấy sàn của giải và các trận đã có sàn (cột slot_id, không phải cột nháp; trận BYE không có sàn).
    const slots = await this.slots.find({ where: { eventId } });
    const views = await this.matchesService.findMatchViews({
      eventId,
      slotId: Not(IsNull()),
    });
    // Bước 4: dựng cây ngày → sàn → trận.
    return buildPublicSchedule({
      event,
      slots,
      rows: views.map(toPublicScheduleRow),
    });
  }

  // Trận có nằm trên lịch công khai không: cùng luật với getPublicSchedule (giải đang hiện, lịch đã công bố, trận đã có
  // sàn). Đổi luật ở một chỗ thì phải đổi chỗ kia, nếu không app xem được điểm của trận không có trên lịch.
  isMatchPublic(matchId: number): Promise<boolean> {
    return this.matches.existsBy({
      id: matchId,
      slotId: Not(IsNull()),
      event: { isPublic: true, schedulePublishedAt: Not(IsNull()) },
    });
  }

  // Lưu bảng xếp sàn nháp rồi trả bảng đã lưu kèm cảnh báo (không chặn).
  async saveSchedule(
    eventId: number,
    board: IScheduleBoard,
  ): Promise<{ schedule: IScheduleView; warnings: string[] }> {
    await this.dataSource.transaction(async (manager) => {
      await lockEvent(manager, eventId);
      await applyBoard(manager, eventId, board);
    });
    const schedule = await this.getSchedule(eventId);
    return {
      schedule,
      warnings: await this.computeWarnings(eventId, schedule),
    };
  }

  // Lưu bảng rồi công bố một ngày hoặc cả giải: chép nháp sang đã công bố, đánh lại số trận (trận trên sàn đã bắt đầu
  // giữ số), ghi lúc công bố. Trả số trận có số, số trận đổi số, cảnh báo (trận giữ nguyên ở ngày đang công bố, rồi cảnh
  // báo bảng nháp).
  async publishSchedule(
    eventId: number,
    dto: PublishScheduleDto,
  ): Promise<IPublishResult> {
    if (
      dto.scope === 'day' &&
      !dto.board.days.some((day) => day.day === dto.day)
    ) {
      throw new BadRequestException('DAY_NOT_FOUND');
    }
    const published = await this.dataSource.transaction(async (manager) => {
      await lockEvent(manager, eventId);
      const startedSlotIds = await applyBoard(manager, eventId, dto.board);
      const slots = await manager.find(Slot, {
        where: { eventId },
        select: { id: true, dayNumber: true, displayOrder: true },
      });
      const matches = await manager.find(Match, {
        where: { eventId },
        relations: { category: true },
        select: {
          id: true,
          categoryId: true,
          roundNumber: true,
          boutNumber: true,
          slotId: true,
          queuePosition: true,
          draftSlotId: true,
          draftQueuePosition: true,
          category: { id: true, name: true, bracketType: true },
        },
      });
      const labels = buildMatchLabels(matches);
      const { changes, warnings } = selectMatchesToPublish(
        matches.map((match) => ({
          id: match.id,
          slotId: match.slotId,
          queuePosition: match.queuePosition,
          draftSlotId: match.draftSlotId,
          draftQueuePosition: match.draftQueuePosition,
          label: labels.get(match.id) ?? `Trận ${match.id}`,
        })),
        new Map(slots.map((slot) => [slot.id, slot.dayNumber])),
        dto.scope,
        dto.day,
      );
      for (const match of matches) {
        const place = changes.get(match.id);
        if (!place) continue;
        await manager.update(
          Match,
          { id: match.id, deletedAt: IsNull() },
          place,
        );
        Object.assign(match, place);
      }

      const { boutNumbers, written, renumbered } = numberPublishedBouts(
        slots.map((slot) => ({
          id: slot.id,
          dayNumber: slot.dayNumber,
          displayOrder: slot.displayOrder,
          started: startedSlotIds.has(slot.id),
        })),
        matches,
      );
      // Chỉ ghi trận đổi số: xóa số cũ của chúng trước rồi mới gán, để không lúc nào hai trận trùng số (unique
      // uq_matches_event_bout). Trận giữ số không đổi không bị đụng, nên số mới không bao giờ trùng số của trận đó.
      const changed = matches.filter(
        (match) => (boutNumbers.get(match.id) ?? null) !== match.boutNumber,
      );
      if (changed.length > 0) {
        await manager.update(
          Match,
          { id: In(changed.map((match) => match.id)) },
          { boutNumber: null },
        );
      }
      for (const match of changed) {
        const boutNumber = boutNumbers.get(match.id) ?? null;
        if (boutNumber === null) continue;
        await manager.update(Match, { id: match.id }, { boutNumber });
      }
      await manager.update(
        Event,
        { id: eventId },
        { schedulePublishedAt: new Date() },
      );
      return { written, renumbered, warnings };
    });
    const schedule = await this.getSchedule(eventId);
    return {
      ok: true,
      written: published.written,
      renumbered: published.renumbered,
      warnings: [
        ...published.warnings,
        ...(await this.computeWarnings(eventId, schedule)),
      ],
    };
  }

  // Cảnh báo bảng xếp sàn nháp: nạp mọi trận của hạng mục đã công bố sơ đồ (kể cả BYE để biết số vòng, trận nguồn) bằng
  // một câu đọc rồi gọi buildScheduleWarnings.
  private async computeWarnings(
    eventId: number,
    schedule: IScheduleView,
  ): Promise<string[]> {
    const matches = await this.matches.find({
      where: { eventId, category: { bracketState: 'PUBLISHED' } },
      relations: {
        category: { discipline: true },
        redRegistration: true,
        blueRegistration: true,
      },
    });
    const labels = buildMatchLabels(matches);
    const playable = matches.filter((match) => match.status !== 'BYE');
    const feeders = groupIds(playable, (match) => match.nextMatchId);
    playable.sort(
      (a, b) =>
        compareCategories(a.category, b.category) ||
        a.roundNumber - b.roundNumber ||
        a.branchPosition - b.branchPosition,
    );
    return buildScheduleWarnings({
      slots: schedule.slots.map(({ slot, queue }) => ({
        id: slot.id,
        name: slot.name,
        dayNumber: slot.dayNumber,
        startTime: slot.startTime,
        matchMinutes: slot.matchMinutes,
        restMinutes: slot.restMinutes,
        delayMinutes: slot.delayMinutes,
        maxMatches: slot.maxMatches,
        queue,
      })),
      matches: playable.map((match) => ({
        id: match.id,
        label: labels.get(match.id) ?? `Trận ${match.id}`,
        categoryId: match.categoryId,
        categoryName: match.category.name,
        feederMatchIds: feeders.get(match.id) ?? [],
        athleteIds: [
          match.redRegistration?.athleteId,
          match.blueRegistration?.athleteId,
        ].filter((id): id is number => id !== undefined),
        status: match.status,
      })),
    });
  }
}

// Khóa dòng giải (việc đầu tiên của mọi thao tác ghi lịch); không có thì 404, đã kết thúc thì 409 EVENT_ENDED.
async function lockEvent(
  manager: EntityManager,
  eventId: number,
): Promise<Event> {
  const event = await manager.findOne(Event, {
    where: { id: eventId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
  if (event.status === 'ENDED') throw new ConflictException('EVENT_ENDED');
  return event;
}

// Ghi bảng xếp sàn (giải đã khóa): kiểm hết rồi mới ghi. Sàn đã bắt đầu chỉ được đổi tên; ngày hợp lệ; sàn thuộc giải,
// ngày của sàn có trong bảng; sàn còn trận đã công bố không bị xóa, không đổi ngày; trận trong hàng chờ xếp được và
// không lặp. Rồi tạo/sửa sàn, xóa mềm sàn bị bỏ, xóa nháp cả giải, ghi nháp theo hàng chờ (trận của sàn đã bắt đầu giữ
// đúng vị trí đã công bố, kể cả khi hàng chờ có chỗ trống, để công bố lại không đổi giờ của nó). Trả id các sàn đã bắt đầu.
async function applyBoard(
  manager: EntityManager,
  eventId: number,
  board: IScheduleBoard,
): Promise<Set<number>> {
  const storedSlots = await manager.find(Slot, { where: { eventId } });
  const published = await manager.find(Match, {
    where: { eventId, slotId: Not(IsNull()) },
    select: { id: true, slotId: true, queuePosition: true, status: true },
    order: { queuePosition: 'ASC' },
  });
  const publishedQueues = groupIds(published, (match) => match.slotId);
  const startedSlotIds = new Set(
    published
      .filter(
        (match) => match.status === 'FIGHTING' || match.status === 'FINISHED',
      )
      .map((match) => match.slotId as number),
  );
  assertStartedSlotsUnchanged(
    storedSlots.map((slot) =>
      toStoredSlot(
        slot,
        publishedQueues.get(slot.id) ?? [],
        startedSlotIds.has(slot.id),
      ),
    ),
    board,
  );

  assertValidDays(board.days);
  const dateByDay = new Map(board.days.map((day) => [day.day, day.date]));
  const storedById = new Map(storedSlots.map((slot) => [slot.id, slot]));
  const keptIds = new Set<number>();
  for (const sent of board.slots) {
    if (!dateByDay.has(sent.day)) {
      throw new BadRequestException('SLOT_DAY_INVALID');
    }
    if (sent.id === undefined || sent.id === null) continue;
    const stored = storedById.get(sent.id);
    if (!stored || keptIds.has(sent.id)) {
      throw new NotFoundException('SLOT_NOT_FOUND');
    }
    keptIds.add(sent.id);
    if (publishedQueues.has(stored.id) && sent.day !== stored.dayNumber) {
      throw new ConflictException('SLOT_IN_USE');
    }
  }
  const removed = storedSlots.filter((slot) => !keptIds.has(slot.id));
  if (removed.some((slot) => publishedQueues.has(slot.id))) {
    throw new ConflictException('SLOT_IN_USE');
  }

  const queuedIds = board.slots.flatMap((slot) => slot.queue);
  if (new Set(queuedIds).size !== queuedIds.length) {
    throw new BadRequestException('MATCH_DUPLICATED_IN_BOARD');
  }
  if (queuedIds.length > 0) {
    const schedulable = await manager.count(Match, {
      where: {
        id: In(queuedIds),
        eventId,
        status: Not('BYE'),
        category: { bracketState: 'PUBLISHED' },
      },
    });
    if (schedulable !== queuedIds.length) {
      throw new BadRequestException('MATCH_NOT_SCHEDULABLE');
    }
  }

  const slotIds: number[] = [];
  for (const sent of board.slots) {
    const fields = {
      dayNumber: sent.day,
      date: dateByDay.get(sent.day) as string,
      name: sent.name,
      startTime: `${sent.start_time}:00`,
      matchMinutes: sent.match_minutes,
      restMinutes: sent.rest_minutes,
      delayMinutes: sent.delay_minutes,
      maxMatches: sent.max_matches ?? null,
      displayOrder: sent.display_order,
    };
    if (sent.id === undefined || sent.id === null) {
      const created = await manager.save(
        Slot,
        manager.create(Slot, { eventId, ...fields }),
      );
      slotIds.push(created.id);
      continue;
    }
    await manager.update(
      Slot,
      { id: sent.id, deletedAt: IsNull() },
      startedSlotIds.has(sent.id) ? { name: sent.name } : fields,
    );
    slotIds.push(sent.id);
  }
  if (removed.length > 0) {
    await manager.softDelete(Slot, {
      id: In(removed.map((slot) => slot.id)),
    });
  }
  await manager.update(
    Match,
    { eventId, deletedAt: IsNull() },
    { draftSlotId: null, draftQueuePosition: null },
  );
  const publishedPositions = new Map(
    published.map((match) => [match.id, match.queuePosition]),
  );
  for (const [index, sent] of board.slots.entries()) {
    const slotId = slotIds[index];
    const keepPublished = startedSlotIds.has(slotId);
    for (const [position, id] of sent.queue.entries()) {
      await manager.update(
        Match,
        { id, deletedAt: IsNull() },
        {
          draftSlotId: slotId,
          draftQueuePosition: keepPublished
            ? (publishedPositions.get(id) ?? position)
            : position,
        },
      );
    }
  }
  return startedSlotIds;
}

// Ngày trong bảng: số ngày không trùng, ngày lịch có thật và không trùng; sai thì 400 DAYS_INVALID.
function assertValidDays(days: { day: number; date: string }[]): void {
  const dayNumbers = new Set(days.map((day) => day.day));
  const dates = new Set(days.map((day) => day.date));
  const valid =
    dayNumbers.size === days.length &&
    dates.size === days.length &&
    days.every((day) => isCalendarDate(day.date));
  if (!valid) throw new BadRequestException('DAYS_INVALID');
}

// Sàn trong DB sang dạng so sánh của assertStartedSlotsUnchanged (giờ HH:MM).
function toStoredSlot(
  slot: Slot,
  publishedQueue: number[],
  started: boolean,
): IStoredSlot {
  return {
    id: slot.id,
    name: slot.name,
    dayNumber: slot.dayNumber,
    date: slot.date,
    startTime: slot.startTime.slice(0, 5),
    matchMinutes: slot.matchMinutes,
    restMinutes: slot.restMinutes,
    delayMinutes: slot.delayMinutes,
    maxMatches: slot.maxMatches,
    displayOrder: slot.displayOrder,
    publishedQueue,
    started,
  };
}

// Các cặp (ngày, ngày lịch) khác nhau của sàn đã sắp theo ngày.
function listSlotDays(
  slots: Pick<Slot, 'dayNumber' | 'date'>[],
): { day: number; date: string }[] {
  const days = new Map<number, string>();
  for (const slot of slots) days.set(slot.dayNumber, slot.date);
  return [...days]
    .sort(([a], [b]) => a - b)
    .map(([day, date]) => ({ day, date }));
}

// Gom id trận theo khóa (sàn, trận kế…), giữ thứ tự đầu vào; trận có khóa null bị bỏ.
function groupIds(
  matches: Match[],
  keyOf: (match: Match) => number | null,
): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  for (const match of matches) {
    const key = keyOf(match);
    if (key === null) continue;
    const ids = groups.get(key) ?? [];
    ids.push(match.id);
    groups.set(key, ids);
  }
  return groups;
}

// Nhãn trận trong cảnh báo: "<hạng mục> <nhãn vòng> (#<số> | trận <id>)". `matches` phải đủ các vòng của hạng mục (đã
// nạp hạng mục) để biết số vòng.
function buildMatchLabels(matches: Match[]): Map<number, string> {
  const totalRounds = new Map<number, number>();
  for (const match of matches) {
    totalRounds.set(
      match.categoryId,
      Math.max(totalRounds.get(match.categoryId) ?? 0, match.roundNumber),
    );
  }
  return new Map(
    matches.map((match) => {
      const round = formatRoundLabel(
        match.category.bracketType === 'SINGLE_ELIMINATION',
        totalRounds.get(match.categoryId) ?? match.roundNumber,
        match.roundNumber,
      );
      const number =
        match.boutNumber !== null ? `#${match.boutNumber}` : `trận ${match.id}`;
      return [match.id, `${match.category.name} ${round} (${number})`];
    }),
  );
}
