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
import { WEIGH_WALKOVER_DESCRIPTION } from '../../common/constants';
import { formatAgeGroup } from '../categories/category-order';
import { Event } from '../events/entities/event.entity';
import type { Corner } from '../matches/entities/match.entity';
import { MatchesService } from '../matches/matches.service';
import { formatRoundLabel, getRegistrationPerson } from '../matches/matches.utils';
import type { IMatchView } from '../matches/types/matches.types';
import type { Registration } from '../registrations/entities/registration.entity';
import { Slot } from '../schedules/entities/slot.entity';
import type { WeighEntryChangeDto } from './dto/save-weigh-entries.dto';
import { WeighIn } from './entities/weigh-in.entity';
import type {
  CornerWeighState,
  IWeighCorner,
  IWeighDaySummary,
  IWeighEntryView,
} from './types/weigh-in.types';
import {
  computeWeighDayStats,
  decideWeighOutcome,
  parseWeightLimit,
} from './weigh-in.utils';

const CORNER_KEYS: readonly { key: 'red' | 'blue'; corner: Corner }[] = [
  { key: 'red', corner: 'RED' },
  { key: 'blue', corner: 'BLUE' },
];

// Cân võ sĩ theo ngày thi đấu: ngày và trận lấy từ lịch ĐÃ công bố (matches.slot_id, slots.day_number). Mỗi hồ sơ cân
// một lần mỗi ngày (bảng weigh_ins). Chốt cân: góc rớt bị xử thua WO qua MatchesService.recordResult (người thắng vào
// trận kế như ghi kết quả thường), mọi dòng cân của trận đã xử lý bị khóa.
@Injectable()
export class WeighInService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly matchesService: MatchesService,
    @InjectRepository(WeighIn) private readonly weighIns: Repository<WeighIn>,
    @InjectRepository(Slot) private readonly slots: Repository<Slot>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
  ) {}

  // Danh sách buổi cân (mỗi ngày có sàn) kèm tiến độ; null khi giải chưa công bố lịch. Giải không có thì 404.
  async listDays(eventId: number): Promise<IWeighDaySummary[] | null> {
    const event = await this.getEvent(eventId);
    if (!event.schedulePublishedAt) return null;
    const slots = await this.slots.find({
      where: { eventId },
      order: { dayNumber: 'ASC', displayOrder: 'ASC' },
    });
    const views = await this.matchesService.findMatchViews({
      eventId,
      status: Not('BYE'),
      slotId: Not(IsNull()),
    });
    const days = new Map<number, { date: string; mats: number }>();
    for (const slot of slots) {
      const day = days.get(slot.dayNumber) ?? { date: slot.date, mats: 0 };
      day.mats += 1;
      days.set(slot.dayNumber, day);
    }
    const summaries: IWeighDaySummary[] = [];
    for (const [day, info] of days) {
      const dayViews = views.filter((view) => view.match.slot?.dayNumber === day);
      const entries = await this.findDayEntries(eventId, day);
      summaries.push(this.buildSummary(day, info, dayViews, entries));
    }
    return summaries;
  }

  // Một buổi cân: tóm tắt và mọi góc của các trận trong ngày (theo số trận). Lịch chưa công bố 409, giải không có 404.
  async getDay(
    eventId: number,
    day: number,
  ): Promise<{ summary: IWeighDaySummary; corners: IWeighCorner[] }> {
    const { views, entries, info } = await this.loadDay(eventId, day);
    return {
      summary: this.buildSummary(day, info, views, entries),
      corners: views.flatMap((view) => this.buildCorners(view, entries)),
    };
  }

  // Ghi các dòng cân vừa sửa (autosave). Hồ sơ phải đứng ở một góc trận của ngày (400 REGISTRATION_NOT_IN_DAY), không
  // gửi trùng hồ sơ (400 DUPLICATE_ENTRY), dòng đã chốt hoặc mọi trận của hồ sơ trong ngày đã xong thì 409.
  async saveEntries(
    eventId: number,
    day: number,
    changes: WeighEntryChangeDto[],
  ): Promise<void> {
    if (new Set(changes.map((change) => change.registration_id)).size !== changes.length) {
      throw new BadRequestException('DUPLICATE_ENTRY');
    }
    await this.dataSource.transaction(async (manager) => {
      await this.lockEvent(manager, eventId);
      const { views } = await this.loadDay(eventId, day);
      const playable = new Map<number, boolean>();
      for (const view of views) {
        for (const registration of [view.match.redRegistration, view.match.blueRegistration]) {
          if (!registration) continue;
          playable.set(
            registration.id,
            (playable.get(registration.id) ?? false) || view.match.status === 'SCHEDULED',
          );
        }
      }
      const existing = new Map(
        (await manager.find(WeighIn, { where: { eventId, dayNumber: day } })).map(
          (row) => [row.registrationId, row],
        ),
      );
      for (const change of changes) {
        const canWeigh = playable.get(change.registration_id);
        if (canWeigh === undefined) throw new BadRequestException('REGISTRATION_NOT_IN_DAY');
        const row = existing.get(change.registration_id);
        if (row?.committedAt || !canWeigh) throw new ConflictException('WEIGH_COMMITTED');
        const target =
          row ??
          manager.create(WeighIn, {
            eventId,
            registrationId: change.registration_id,
            dayNumber: day,
            weighTime: null,
            weightKg: null,
            status: null,
            committedAt: null,
          });
        if (change.weigh_time !== undefined) target.weighTime = change.weigh_time;
        if (change.weight_kg !== undefined) target.weightKg = change.weight_kg;
        if (change.status !== undefined) target.status = change.status;
        await manager.save(target);
      }
    });
  }

  // Chốt cân một buổi: trận một góc rớt cân → góc kia thắng WO (người thắng vào trận kế), rồi khóa dòng cân của mọi
  // trận đã xử lý. Trận còn góc chưa có người, chưa cân, hoặc hai góc rớt thì giữ chờ (không khóa). Chạy lại được:
  // trận đã xong bị bỏ qua. Trả số trận còn giữ chờ.
  async commitDay(eventId: number, day: number): Promise<{ held: number }> {
    const { views, entries } = await this.loadDay(eventId, day);
    let held = 0;
    const lockedRegistrationIds = new Set<number>();
    for (const view of views) {
      const { match } = view;
      const red = match.redRegistration;
      const blue = match.blueRegistration;
      let settled = match.status !== 'SCHEDULED';
      if (!settled) {
        const outcome = decideWeighOutcome(
          this.cornerState(red, entries),
          this.cornerState(blue, entries),
        );
        if (outcome.kind === 'OK') settled = true;
        else if (outcome.kind === 'WALKOVER' && outcome.winCorner) {
          await this.matchesService.recordResult(match.id, {
            winCorner: outcome.winCorner,
            resultType: 'WALKOVER',
            finishRound: null,
            finishTime: null,
            description: WEIGH_WALKOVER_DESCRIPTION,
          });
          settled = true;
        } else held += 1;
      }
      if (settled) {
        for (const registration of [red, blue]) {
          if (registration) lockedRegistrationIds.add(registration.id);
        }
      }
    }
    if (lockedRegistrationIds.size > 0) {
      await this.weighIns.update(
        {
          eventId,
          dayNumber: day,
          registrationId: In([...lockedRegistrationIds]),
          committedAt: IsNull(),
          deletedAt: IsNull(),
        },
        { committedAt: new Date() },
      );
    }
    return { held };
  }

  // Giải theo id; không có thì 404 EVENT_NOT_FOUND.
  private async getEvent(eventId: number): Promise<Event> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return event;
  }

  // Khóa dòng giải (việc đầu tiên của transaction ghi, thứ tự khóa chung của app); giải không có thì 404.
  private async lockEvent(manager: EntityManager, eventId: number): Promise<void> {
    const event = await manager.findOne(Event, {
      where: { id: eventId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
  }

  // Trận (trừ BYE) của sàn trong ngày kèm dòng cân của ngày. Lịch chưa công bố 409 SCHEDULE_NOT_PUBLISHED, ngày không
  // có sàn 404 DAY_NOT_FOUND.
  private async loadDay(eventId: number, day: number) {
    const event = await this.getEvent(eventId);
    if (!event.schedulePublishedAt) throw new ConflictException('SCHEDULE_NOT_PUBLISHED');
    const daySlots = await this.slots.find({ where: { eventId, dayNumber: day } });
    if (daySlots.length === 0) throw new NotFoundException('DAY_NOT_FOUND');
    const views = await this.matchesService.findMatchViews({
      eventId,
      status: Not('BYE'),
      slot: { dayNumber: day },
    });
    views.sort(
      (a, b) =>
        (a.match.boutNumber ?? Number.MAX_SAFE_INTEGER) -
          (b.match.boutNumber ?? Number.MAX_SAFE_INTEGER) || a.match.id - b.match.id,
    );
    const entries = await this.findDayEntries(eventId, day);
    return {
      views,
      entries,
      info: { date: daySlots[0].date, mats: daySlots.length },
    };
  }

  // Dòng cân của một ngày, theo id hồ sơ.
  private async findDayEntries(eventId: number, day: number): Promise<Map<number, WeighIn>> {
    const rows = await this.weighIns.find({ where: { eventId, dayNumber: day } });
    return new Map(rows.map((row) => [row.registrationId, row]));
  }

  // Trạng thái một góc để quyết định chốt: TBD khi chưa có người, còn lại là kết quả cân (null = chưa cân).
  private cornerState(
    registration: Registration | null,
    entries: Map<number, WeighIn>,
  ): CornerWeighState {
    if (!registration) return 'TBD';
    return entries.get(registration.id)?.status ?? null;
  }

  // Dòng cân như BTC thấy; chưa có dòng thì rỗng.
  private toEntryView(row: WeighIn | undefined): IWeighEntryView {
    return {
      time: row?.weighTime ?? '',
      kg: row?.weightKg == null ? '' : String(row.weightKg),
      status: row?.status ?? null,
      committed: !!row?.committedAt,
    };
  }

  // Hai góc của một trận: người cần cân, hoặc chỗ giữ ("Chờ thắng trận #n", "Đặc cách", "Chưa xác định").
  private buildCorners(view: IMatchView, entries: Map<number, WeighIn>): IWeighCorner[] {
    const { match, totalRounds, isKnockout } = view;
    const base = {
      match_id: match.id,
      bout: match.boutNumber,
      round_label: formatRoundLabel(isKnockout, totalRounds, match.roundNumber),
      category_id: match.categoryId,
      category_name: match.category.name,
      age_group: formatAgeGroup(match.category.ageMin, match.category.ageMax),
      limit_kg: parseWeightLimit(match.category.weightClass),
      match_finished: match.status === 'FINISHED',
    };
    return CORNER_KEYS.map(({ key, corner }): IWeighCorner => {
      const registration = corner === 'RED' ? match.redRegistration : match.blueRegistration;
      if (!registration) {
        const feeder = corner === 'RED' ? view.feeders.red : view.feeders.blue;
        const placeholder = feeder
          ? feeder.status === 'BYE'
            ? 'Đặc cách'
            : `Chờ thắng trận #${feeder.boutNumber ?? '?'}`
          : 'Chưa xác định';
        return { ...base, corner: key, tbd: true, placeholder };
      }
      const { club } = registration.athlete;
      return {
        ...base,
        corner: key,
        tbd: false,
        entry_id: registration.id,
        name: getRegistrationPerson(registration).name,
        unit: club.name,
        unit_short: club.shortName,
        gender: registration.snapshot?.gender ?? registration.athlete.gender,
        entry: this.toEntryView(entries.get(registration.id)),
      };
    });
  }

  // Tóm tắt một ngày: số liệu cân và đã chốt chưa (mọi trận đã đấu/xong, hoặc hai góc có người và đã khóa dòng cân).
  private buildSummary(
    day: number,
    info: { date: string; mats: number },
    views: IMatchView[],
    entries: Map<number, WeighIn>,
  ): IWeighDaySummary {
    const corners = views.flatMap((view) =>
      CORNER_KEYS.map(({ corner }) => {
        const registration =
          corner === 'RED' ? view.match.redRegistration : view.match.blueRegistration;
        const row = registration ? entries.get(registration.id) : undefined;
        return {
          registrationId: registration?.id ?? null,
          status: row?.status ?? null,
          hasInput: !!row && (row.weightKg !== null || row.weighTime !== null),
        };
      }),
    );
    const committed =
      views.length > 0 &&
      views.every(({ match }) => {
        if (match.status !== 'SCHEDULED') return true;
        const { redRegistration: red, blueRegistration: blue } = match;
        return (
          !!red &&
          !!blue &&
          !!entries.get(red.id)?.committedAt &&
          !!entries.get(blue.id)?.committedAt
        );
      });
    const savedAt = [...entries.values()].reduce<Date | null>(
      (latest, row) => (!latest || row.updatedAt > latest ? row.updatedAt : latest),
      null,
    );
    return {
      day,
      date: info.date,
      committed,
      saved_at: savedAt ? formatClock(savedAt) : '',
      mats: info.mats,
      matches: views.length,
      stats: computeWeighDayStats(corners),
    };
  }
}

// Giờ trong ngày HH:MM:SS (giờ máy chủ) để màn cân hiện "đã lưu lúc".
function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}
