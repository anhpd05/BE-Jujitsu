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
import {
  BRACKET_MAX_ENTRIES,
  BRACKET_MAX_PER_CLUB,
  BRACKET_MIN_CLUBS,
} from '../../common/constants';
import {
  type BracketType,
  Category,
} from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchesService } from '../matches/matches.service';
import {
  formatRoundLabel,
  getRegistrationPerson,
} from '../matches/matches.utils';
import type { IMatchView } from '../matches/types/matches.types';
import { Registration } from '../registrations/entities/registration.entity';
import {
  buildKnockoutPlan,
  buildRoundRobinPlan,
  drawKnockoutSlots,
  drawRoundRobin,
  findSameClubFirstRoundPairs,
} from './brackets.utils';
import type {
  IBracketPlan,
  IBracketRound,
  IBracketSetup,
  IBracketView,
} from './types/brackets.types';

// Sơ đồ thi đấu của hạng mục: bốc thăm (KO/RR), bốc lại, xếp tay KO, đổi góc RR, công bố. Mỗi thao tác ghi chạy trong
// một transaction, việc đầu tiên là khóa dòng giải (thứ tự khóa chung của app), kiểm hết điều kiện rồi mới ghi.
@Injectable()
export class BracketsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
    private readonly matches: MatchesService,
  ) {}

  // Người đủ điều kiện bốc thăm, số CLB và các luật bốc thăm bị vi phạm (chỉ cảnh báo); hạng mục không có thì 404.
  async getBracketSetup(categoryId: number): Promise<IBracketSetup> {
    await this.findCategory(categoryId);
    const participants = await loadParticipants(this.registrations, categoryId);
    const clubs = new Map<number, { name: string; count: number }>();
    for (const { athlete } of participants) {
      const club = clubs.get(athlete.clubId);
      if (club) club.count += 1;
      else clubs.set(athlete.clubId, { name: athlete.club.name, count: 1 });
    }
    const violations: string[] = [];
    if (clubs.size < BRACKET_MIN_CLUBS) {
      violations.push(
        `Số đơn vị tối thiểu: ${BRACKET_MIN_CLUBS} — hiện có ${clubs.size} đơn vị.`,
      );
    }
    for (const club of clubs.values()) {
      if (club.count > BRACKET_MAX_PER_CLUB) {
        violations.push(
          `${club.name} có ${club.count} võ sĩ — vượt mức cho phép ${BRACKET_MAX_PER_CLUB}.`,
        );
      }
    }
    return { participants, clubCount: clubs.size, violations };
  }

  // Sơ đồ cho trang công khai: chỉ sơ đồ đã công bố của giải đang hiện, còn lại null như chưa bốc (không lộ bản nháp);
  // hạng mục không có thì 404 CATEGORY_NOT_FOUND.
  async getPublicBracket(categoryId: number): Promise<IBracketView | null> {
    const category = await this.categories.findOne({
      where: { id: categoryId },
      relations: { event: true },
    });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    if (category.bracketState !== 'PUBLISHED' || !category.event.isPublic) {
      return null;
    }
    return this.getBracket(categoryId);
  }

  // Sơ đồ của hạng mục (KO gồm cả trận BYE); chưa bốc thì null; hạng mục không có thì 404.
  async getBracket(categoryId: number): Promise<IBracketView | null> {
    const category = await this.findCategory(categoryId);
    if (category.bracketState === 'NONE') return null;
    const [views, participants] = await Promise.all([
      this.matches.findMatchViews({ categoryId }),
      loadParticipants(this.registrations, categoryId),
    ]);
    const isKnockout = category.bracketType === 'SINGLE_ELIMINATION';
    const rounds = groupRounds(views, isKnockout);
    const final = isKnockout
      ? (rounds.at(-1)?.matches[0]?.match ?? null)
      : null;
    let champion: Registration | null = null;
    if (final?.status === 'FINISHED') {
      champion =
        final.winCorner === 'RED'
          ? final.redRegistration
          : final.blueRegistration;
    }
    return {
      category,
      isKnockout,
      rounds,
      participants,
      champion,
      finalFighting: final?.status === 'FIGHTING',
      sameClubPairs:
        isKnockout && rounds.length > 0
          ? formatSameClubPairs(rounds[0].matches)
          : [],
    };
  }

  // Bốc thăm sơ đồ nháp kiểu `type` từ hồ sơ đã duyệt (thay sơ đồ nháp cũ nếu có). Lỗi theo thứ tự kiểm: hạng mục
  // không có 404; giải đã kết thúc, chưa khóa danh sách, sơ đồ đã công bố 409; dưới 2 hoặc quá 256 người 400; trận đã
  // nằm trong bảng xếp sàn nháp 409.
  async createBracket(
    categoryId: number,
    type: BracketType,
    avoidSameClub: boolean,
  ): Promise<IBracketView | null> {
    await this.dataSource.transaction(async (manager) => {
      const { category, event } = await lockCategory(manager, categoryId);
      assertEventNotEnded(event);
      if (!category.isLocked) {
        throw new ConflictException('CATEGORY_NOT_LOCKED');
      }
      if (category.bracketState === 'PUBLISHED') {
        throw new ConflictException('BRACKET_PUBLISHED');
      }
      const participants = await loadParticipants(
        manager.getRepository(Registration),
        categoryId,
      );
      assertEntryCount(participants.length);
      const inDraftSchedule = await manager.existsBy(Match, {
        categoryId,
        draftSlotId: Not(IsNull()),
      });
      if (inDraftSchedule) throw new ConflictException('BRACKET_SCHEDULED');
      await replaceCategoryMatches(
        manager,
        category,
        drawPlan(type, participants, avoidSameClub),
      );
      await manager.update(
        Category,
        { id: categoryId, deletedAt: IsNull() },
        { bracketType: type, bracketState: 'DRAFT' },
      );
    });
    return this.getBracket(categoryId);
  }

  // Bốc lại cùng kiểu sơ đồ, luôn tách CLB; sơ đồ đã công bố quay về nháp. Lỗi: chưa có sơ đồ 404; giải đã kết thúc
  // 409; dưới 2 hoặc quá 256 người 400; đã có trận đấu hoặc trận nằm trong lịch (nháp hay đã công bố) 409.
  async redrawBracket(categoryId: number): Promise<IBracketView | null> {
    await this.dataSource.transaction(async (manager) => {
      const { category, event } = await lockCategory(manager, categoryId);
      if (category.bracketState === 'NONE') {
        throw new NotFoundException('BRACKET_NOT_FOUND');
      }
      assertEventNotEnded(event);
      const participants = await this.loadRedrawableParticipants(
        manager,
        categoryId,
      );
      await replaceCategoryMatches(
        manager,
        category,
        drawPlan(category.bracketType, participants, true),
      );
      await manager.update(
        Category,
        { id: categoryId, deletedAt: IsNull() },
        { bracketState: 'DRAFT' },
      );
    });
    return this.getBracket(categoryId);
  }

  // Công bố sơ đồ nháp (trận mới được xếp sàn, ghi kết quả); sơ đồ không ở trạng thái nháp thì 409.
  async publishBracket(categoryId: number): Promise<IBracketView | null> {
    await this.dataSource.transaction(async (manager) => {
      const { category } = await lockCategory(manager, categoryId);
      if (category.bracketState !== 'DRAFT') {
        throw new ConflictException('BRACKET_NOT_DRAFT');
      }
      await manager.update(
        Category,
        { id: categoryId, deletedAt: IsNull() },
        { bracketState: 'PUBLISHED' },
      );
    });
    return this.getBracket(categoryId);
  }

  // BTC xếp tay sơ đồ KO nháp theo đúng thứ tự `slots` (id hồ sơ, null là BYE; cặp vòng 1 là ô 2i, 2i+1). Lỗi: không
  // phải KO 400; không ở trạng thái nháp 409; điều kiện như bốc lại; `slots` không khớp hồ sơ đã duyệt 400 INVALID_SLOTS.
  async saveKnockoutSlots(
    categoryId: number,
    slots: (number | null)[],
  ): Promise<IBracketView | null> {
    await this.dataSource.transaction(async (manager) => {
      const { category, event } = await lockCategory(manager, categoryId);
      if (category.bracketType !== 'SINGLE_ELIMINATION') {
        throw new BadRequestException('NOT_KNOCKOUT');
      }
      if (category.bracketState !== 'DRAFT') {
        throw new ConflictException('BRACKET_NOT_DRAFT');
      }
      assertEventNotEnded(event);
      const participants = await this.loadRedrawableParticipants(
        manager,
        categoryId,
      );
      // buildKnockoutPlan kiểm từng ô: phần tử không phải id hồ sơ đã duyệt (kể cả sai kiểu) thì 400 INVALID_SLOTS.
      const plan = buildKnockoutPlan(
        slots,
        participants.map((registration) => registration.id),
      );
      await replaceCategoryMatches(manager, category, plan);
    });
    return this.getBracket(categoryId);
  }

  // Đổi góc đỏ ↔ xanh của các trận vòng tròn chưa đấu. Lỗi: hạng mục không phải vòng tròn 400 NOT_ROUND_ROBIN; trận
  // không thuộc hạng mục hoặc không còn ở trạng thái chờ đấu 400 MATCH_NOT_SWAPPABLE; trận đã có trong lịch công bố 409
  // BRACKET_SCHEDULED (BTC gỡ khỏi lịch trước). Lý do chặn: sân chấm theo gói ngày đã tải, tin kết quả (E1) chỉ nói góc
  // thắng; đổi góc sau khi sân tải gói thì kết quả ghi nhầm người.
  async swapRoundRobinCorners(
    categoryId: number,
    matchIds: number[],
  ): Promise<IBracketView | null> {
    await this.dataSource.transaction(async (manager) => {
      const { category } = await lockCategory(manager, categoryId);
      if (category.bracketType !== 'ROUND_ROBIN') {
        throw new BadRequestException('NOT_ROUND_ROBIN');
      }
      const ids = [...new Set(matchIds)];
      const matches = await manager.find(Match, {
        where: { id: In(ids), categoryId },
      });
      if (
        matches.length !== ids.length ||
        matches.some((match) => match.status !== 'SCHEDULED')
      ) {
        throw new BadRequestException('MATCH_NOT_SWAPPABLE');
      }
      if (matches.some((match) => match.slotId !== null)) {
        throw new ConflictException('BRACKET_SCHEDULED');
      }
      for (const match of matches) {
        await manager.update(
          Match,
          { id: match.id, deletedAt: IsNull() },
          {
            redRegistrationId: match.blueRegistrationId,
            blueRegistrationId: match.redRegistrationId,
          },
        );
      }
    });
    return this.getBracket(categoryId);
  }

  // Hạng mục chưa xóa; không có thì 404 CATEGORY_NOT_FOUND.
  private async findCategory(categoryId: number): Promise<Category> {
    const category = await this.categories.findOneBy({ id: categoryId });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    return category;
  }

  // Người của lần bốc lại / xếp tay sau khi kiểm: đủ 2–256 người (400), chưa có trận đấu (409 BRACKET_HAS_RESULTS),
  // chưa trận nào nằm trong lịch nháp hay đã công bố (409 BRACKET_SCHEDULED: BTC gỡ khỏi lịch trước).
  private async loadRedrawableParticipants(
    manager: EntityManager,
    categoryId: number,
  ): Promise<Registration[]> {
    const participants = await loadParticipants(
      manager.getRepository(Registration),
      categoryId,
    );
    assertEntryCount(participants.length);
    const hasResults = await manager.existsBy(Match, {
      categoryId,
      status: In(['FIGHTING', 'FINISHED']),
    });
    if (hasResults) throw new ConflictException('BRACKET_HAS_RESULTS');
    const scheduled = await manager.existsBy(Match, [
      { categoryId, slotId: Not(IsNull()) },
      { categoryId, draftSlotId: Not(IsNull()) },
    ]);
    if (scheduled) throw new ConflictException('BRACKET_SCHEDULED');
    return participants;
  }
}

// Hồ sơ được bốc thăm của hạng mục: đã duyệt, cá nhân hoặc trưởng đội, chưa xóa; kèm VĐV + CLB, theo id.
function loadParticipants(
  registrations: Repository<Registration>,
  categoryId: number,
): Promise<Registration[]> {
  return registrations.find({
    where: [
      { categoryId, status: 'CONFIRMED', isLead: IsNull() },
      { categoryId, status: 'CONFIRMED', isLead: true },
    ],
    relations: { athlete: { club: true } },
    order: { id: 'ASC' },
  });
}

// Đọc hạng mục (không khóa) để biết giải, khóa dòng giải, rồi đọc lại hạng mục (có thể vừa đổi trước khi lấy được
// khóa); không có thì 404 CATEGORY_NOT_FOUND.
async function lockCategory(
  manager: EntityManager,
  categoryId: number,
): Promise<{ category: Category; event: Event }> {
  const found = await manager.findOne(Category, {
    where: { id: categoryId },
    select: { id: true, eventId: true },
  });
  if (!found) throw new NotFoundException('CATEGORY_NOT_FOUND');
  const event = await manager.findOne(Event, {
    where: { id: found.eventId },
    lock: { mode: 'pessimistic_write' },
  });
  const category = await manager.findOne(Category, {
    where: { id: categoryId },
  });
  if (!event || !category) throw new NotFoundException('CATEGORY_NOT_FOUND');
  return { category, event };
}

// Báo 409 EVENT_ENDED khi giải đã kết thúc (chặn bốc thăm, bốc lại, xếp tay).
function assertEventNotEnded(event: Event): void {
  if (event.status === 'ENDED') throw new ConflictException('EVENT_ENDED');
}

// Sơ đồ cần 2 người trở lên và không quá BRACKET_MAX_ENTRIES (bốc thăm quá chậm).
function assertEntryCount(entryCount: number): void {
  if (entryCount < 2) throw new BadRequestException('NOT_ENOUGH_ENTRIES');
  if (entryCount > BRACKET_MAX_ENTRIES) {
    throw new BadRequestException('TOO_MANY_ENTRIES');
  }
}

// Bốc thăm rồi dựng mọi trận của sơ đồ kiểu `type` (nguồn ngẫu nhiên crypto mặc định của hàm bốc).
function drawPlan(
  type: BracketType,
  participants: Registration[],
  avoidSameClub: boolean,
): IBracketPlan {
  const entries = participants.map((registration) => ({
    registrationId: registration.id,
    clubId: registration.athlete.clubId,
  }));
  if (type === 'ROUND_ROBIN')
    return buildRoundRobinPlan(drawRoundRobin(entries));
  return buildKnockoutPlan(
    drawKnockoutSlots(entries, avoidSameClub),
    entries.map((entry) => entry.registrationId),
  );
}

// Xóa mềm trận cũ của hạng mục rồi lưu trận của `plan` từ vòng cuối về vòng 1: trận vòng sau có id trước, nên trận
// vòng trước gán được next_match_id theo vị trí trận kế.
async function replaceCategoryMatches(
  manager: EntityManager,
  category: Category,
  plan: IBracketPlan,
): Promise<void> {
  await manager.softDelete(Match, { categoryId: category.id });
  let nextRoundIds: number[] = [];
  for (const round of [...plan.rounds].reverse()) {
    const saved = await manager.save(
      Match,
      round.map((planned) =>
        manager.create(Match, {
          eventId: category.eventId,
          categoryId: category.id,
          roundNumber: planned.roundNumber,
          branchPosition: planned.branchPosition,
          redRegistrationId: planned.redRegistrationId,
          blueRegistrationId: planned.blueRegistrationId,
          status: planned.status,
          winCorner: planned.winCorner,
          nextMatchId:
            planned.nextBranchPosition === null
              ? null
              : nextRoundIds[planned.nextBranchPosition],
          nextCorner: planned.nextCorner,
        }),
      ),
    );
    nextRoundIds = saved.map((match) => match.id);
  }
}

// Gom trận theo vòng (vòng 1 trước), trong vòng theo vị trí, kèm nhãn vòng.
function groupRounds(
  views: IMatchView[],
  isKnockout: boolean,
): IBracketRound[] {
  const totalRounds = views[0]?.totalRounds ?? 0;
  const rounds: IBracketRound[] = Array.from(
    { length: totalRounds },
    (_, index) => ({
      label: formatRoundLabel(isKnockout, totalRounds, index + 1),
      matches: [],
    }),
  );
  const sorted = [...views].sort(
    (a, b) => a.match.branchPosition - b.match.branchPosition,
  );
  for (const view of sorted)
    rounds[view.match.roundNumber - 1].matches.push(view);
  return rounds;
}

// Cặp vòng 1 cùng CLB để BTC soát sơ đồ nháp: "<tên viết tắt hoặc tên CLB>: <tên đỏ> – <tên xanh>".
function formatSameClubPairs(firstRound: IMatchView[]): string[] {
  const byId = new Map<number, Registration>();
  const slots: (number | null)[] = [];
  for (const { match } of firstRound) {
    for (const registration of [
      match.redRegistration,
      match.blueRegistration,
    ]) {
      slots.push(registration?.id ?? null);
      if (registration) byId.set(registration.id, registration);
    }
  }
  const clubIds = new Map(
    [...byId.values()].map((registration) => [
      registration.id,
      registration.athlete.clubId,
    ]),
  );
  return findSameClubFirstRoundPairs(slots, clubIds).flatMap(
    ([redId, blueId]) => {
      const red = byId.get(redId);
      const blue = byId.get(blueId);
      if (!red || !blue) return [];
      const { club } = red.athlete;
      return [
        `${club.shortName || club.name}: ${getRegistrationPerson(red).name} – ${getRegistrationPerson(blue).name}`,
      ];
    },
  );
}
