import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import { Registration } from '../registrations/entities/registration.entity';
import { MedalAdjustment } from './entities/medal-adjustment.entity';
import {
  buildResults,
  type IMedalAdjustmentInput,
  type IResultCategory,
  type IResultPerson,
} from './results.utils';
import type { IEventResults } from './types/results.types';

// Kết quả chính thức của giải: bục trao giải từng hạng mục và bảng tổng sắp theo CLB. Huy chương tính từ trận mỗi lần
// gọi, rồi áp điều chỉnh của BTC (bảng medal_adjustments), nên sửa kết quả trận là kết quả đổi theo.
@Injectable()
export class ResultsService {
  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
    @InjectRepository(MedalAdjustment)
    private readonly adjustments: Repository<MedalAdjustment>,
  ) {}

  // Điều chỉnh huy chương đã lưu của một hạng mục; hạng mục không có thì 404 CATEGORY_NOT_FOUND.
  async getMedalAdjustments(
    categoryId: number,
  ): Promise<IMedalAdjustmentInput[]> {
    if (!(await this.categories.existsBy({ id: categoryId })))
      throw new NotFoundException('CATEGORY_NOT_FOUND');
    const rows = await this.adjustments.find({
      where: { categoryId },
      order: { registrationId: 'ASC' },
    });
    return rows.map(toAdjustmentInput);
  }

  // Ghi đè toàn bộ điều chỉnh của hạng mục (chỉ giữ dòng khác mặc định). 400 khi hồ sơ không thuộc hạng mục, trùng
  // hồ sơ, hoặc vòng tròn nhập điểm BTC thiếu người được xét; hạng mục không có thì 404.
  async saveMedalAdjustments(
    categoryId: number,
    rows: readonly IMedalAdjustmentInput[],
  ): Promise<void> {
    const category = await this.categories.findOneBy({ id: categoryId });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    const ids = rows.map((r) => r.registrationId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('DUPLICATE_REGISTRATION');
    const inCategory = ids.length
      ? await this.registrations.countBy({ id: In(ids), categoryId })
      : 0;
    if (inCategory !== ids.length)
      throw new BadRequestException('REGISTRATION_NOT_IN_CATEGORY');
    const scored = rows.filter((r) => r.btcPoints !== null);
    if (
      category.bracketType === 'ROUND_ROBIN' &&
      scored.length > 0 &&
      rows.some((r) => r.eligible && r.btcPoints === null)
    )
      throw new BadRequestException('BTC_POINTS_INCOMPLETE');
    const kept = rows.filter(
      (r) => !r.eligible || r.btcPoints !== null || r.decision !== null,
    );
    await this.adjustments.manager.transaction(async (manager) => {
      await manager.delete(MedalAdjustment, { categoryId });
      if (kept.length)
        await manager.insert(
          MedalAdjustment,
          kept.map((r) => ({ categoryId, ...r })),
        );
    });
  }

  // Kết quả cho trang công khai: giải ẩn trả 404 EVENT_NOT_FOUND như giải không có (giống lịch công khai).
  async getPublicResults(eventId: number): Promise<IEventResults> {
    const visible = await this.events.existsBy({ id: eventId, isPublic: true });
    if (!visible) throw new NotFoundException('EVENT_NOT_FOUND');
    return this.getResults(eventId);
  }

  // Trả kết quả của giải (kể cả giải đang ẩn); giải không có thì 404 EVENT_NOT_FOUND.
  async getResults(eventId: number): Promise<IEventResults> {
    const event = await this.events.findOne({ where: { id: eventId } });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const categories = await this.categories.find({
      where: { eventId },
      relations: { discipline: true },
      order: { id: 'ASC' },
    });
    const matches = categories.length
      ? await this.matches.find({
          where: { categoryId: In(categories.map((c) => c.id)) },
          order: { roundNumber: 'ASC', id: 'ASC' },
        })
      : [];
    const adjustments = categories.length
      ? await this.adjustments.find({
          where: { categoryId: In(categories.map((c) => c.id)) },
        })
      : [];
    const registrationIds = [
      ...new Set(
        matches.flatMap((m) =>
          [m.redRegistrationId, m.blueRegistrationId].filter(
            (id): id is number => id !== null,
          ),
        ),
      ),
    ];
    // withDeleted: hồ sơ bị gỡ sau khi đã đấu vẫn phải hiện tên trên bục.
    const registrations = registrationIds.length
      ? await this.registrations.find({
          where: { id: In(registrationIds) },
          relations: { athlete: { club: true } },
          withDeleted: true,
        })
      : [];
    const people = new Map<number, IResultPerson>(
      registrations.map((r) => [
        r.id,
        {
          fullName: r.athlete.fullName,
          dob: r.athlete.dob,
          clubId: r.athlete.club.id,
          clubName: r.athlete.club.name,
          clubShortName: r.athlete.club.shortName,
          clubColor: r.athlete.club.color,
        },
      ]),
    );
    const byCategory = new Map<number, Match[]>();
    for (const m of matches) {
      const list = byCategory.get(m.categoryId) ?? [];
      list.push(m);
      byCategory.set(m.categoryId, list);
    }
    const input: IResultCategory[] = categories.map((c) => ({
      id: c.id,
      name: c.name,
      disciplineId: c.disciplineId,
      disciplineName: c.discipline.name,
      gender: c.gender,
      ageMin: c.ageMin,
      ageMax: c.ageMax,
      type: c.type,
      bracketType: c.bracketType,
      matches: byCategory.get(c.id) ?? [],
      adjustments: adjustments
        .filter((a) => a.categoryId === c.id)
        .map(toAdjustmentInput),
    }));
    return buildResults(input, people);
  }
}

// Dòng bảng medal_adjustments → dạng tính huy chương dùng.
const toAdjustmentInput = (a: MedalAdjustment): IMedalAdjustmentInput => ({
  registrationId: a.registrationId,
  eligible: a.eligible,
  btcPoints: a.btcPoints,
  decision: a.decision,
});
