import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import { Registration } from '../registrations/entities/registration.entity';
import {
  buildResults,
  type IResultCategory,
  type IResultPerson,
} from './results.utils';
import type { IEventResults } from './types/results.types';

// Kết quả chính thức của giải: bục trao giải từng hạng mục và bảng tổng sắp theo CLB. Chỉ đọc; huy chương tính từ trận
// mỗi lần gọi (không có bảng riêng), nên sửa kết quả trận là kết quả đổi theo.
@Injectable()
export class ResultsService {
  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
  ) {}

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
    }));
    return buildResults(input, people);
  }
}
