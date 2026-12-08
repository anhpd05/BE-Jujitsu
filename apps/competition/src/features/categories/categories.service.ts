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
  ILike,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import { Discipline } from '../disciplines/entities/discipline.entity';
import { Event } from '../events/entities/event.entity';
import { compareCategories } from './category-order';
import type { BulkCreateCategoriesDto } from './dto/bulk-create-categories.dto';
import { type BracketState, Category } from './entities/category.entity';
import type {
  CategoryProgress,
  IBulkCreateFailure,
  IBulkCreateResult,
  ICategoryChanges,
  ICategoryWithCounts,
  ICategoryWithProgress,
  IMatchStatusCounts,
  IRegistrationCounts,
} from './types/categories.types';

// Mã lỗi khi tên hạng mục trùng hạng mục khác của giải (409 ở update, nằm trong `failed` ở tạo hàng loạt).
const CATEGORY_NAME_EXISTS = 'CATEGORY_NAME_EXISTS';

// Trường quyết định ai đăng ký được và cách thi đấu: đổi khi hạng mục còn hồ sơ đăng ký thì 409 CATEGORY_IN_USE.
const REGISTRATION_BOUND_FIELDS = [
  'type',
  'disciplineId',
  'gender',
  'ageMin',
  'ageMax',
] as const;

// Trường quyết định sơ đồ đã bốc: đổi khi hạng mục đã có sơ đồ (nháp hay đã công bố) thì 409 CATEGORY_HAS_BRACKET.
const BRACKET_BOUND_FIELDS = ['type', 'bracketType', 'disciplineId'] as const;

// Hạng mục (nội dung thi đấu) của giải do BTC quản lý, cùng phần công khai cho fan. Xóa là xóa mềm: find/findOne tự bỏ
// hạng mục đã xóa; update() thì phải tự lọc deletedAt. Sửa, xóa, khóa chạy trong transaction, việc đầu tiên là khóa dòng
// giải (thứ tự khóa chung với đăng ký), nên không chen với một đăng ký đang ghi vào hạng mục.
@Injectable()
export class CategoriesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Discipline)
    private readonly disciplines: Repository<Discipline>,
  ) {}

  // Trả mọi hạng mục của giải (kể cả giải ẩn) đã sắp: loại hình, giới tính, tuổi, hạng cân, kèm số hồ sơ đăng ký
  // (cá nhân, trưởng đội chưa xóa: tổng, đã duyệt, chờ duyệt) và tiến độ thi đấu; giải không có thì 404.
  async listCategories(eventId: number): Promise<ICategoryWithCounts[]> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const [categories, counts, matchCounts] = await Promise.all([
      this.findSortedCategories(eventId),
      this.countRegistrationsByCategory(eventId),
      this.countMatchesByCategory({ eventId }),
    ]);
    return categories.map((category) => ({
      category,
      counts: counts.get(category.id) ?? { total: 0, approved: 0, pending: 0 },
      progress: getCategoryProgress(
        category.bracketState,
        matchCounts.get(category.id),
      ),
    }));
  }

  // Như listCategories nhưng chỉ cho giải đang hiện công khai, không kèm số đăng ký; giải ẩn hoặc không có đều 404 (không
  // lộ giải ẩn).
  async listPublicCategories(eventId: number): Promise<Category[]> {
    const event = await this.events.findOneBy({
      id: eventId,
      isPublic: true,
    });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return this.findSortedCategories(eventId);
  }

  // Trả một hạng mục kèm loại hình; không có thì 404 CATEGORY_NOT_FOUND.
  async getCategory(id: number): Promise<Category> {
    const category = await this.categories.findOne({
      where: { id },
      relations: { discipline: true },
    });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    return category;
  }

  // Như getCategory, kèm tiến độ thi đấu của hạng mục.
  async getCategoryWithProgress(id: number): Promise<ICategoryWithProgress> {
    const category = await this.getCategory(id);
    const matchCounts = await this.countMatchesByCategory({ id });
    return {
      category,
      progress: getCategoryProgress(category.bracketState, matchCounts.get(id)),
    };
  }

  // Tạo nhiều hạng mục một lần cho giải: dòng trùng tên (với hạng mục có sẵn hoặc dòng trước trong lô) bị bỏ vào
  // `failed`, các dòng khác vẫn tạo. Giải hoặc loại hình không có thì 404, loại hình đang tắt hoặc tuổi sai thì 400.
  async createCategories(
    eventId: number,
    input: BulkCreateCategoriesDto,
  ): Promise<IBulkCreateResult> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    await assertDisciplineUsable(this.disciplines, input.discipline_id);
    assertAgeRange(input.age_min ?? null, input.age_max ?? null);

    const takenNames = await this.findNamesInEvent(eventId);
    const failed: IBulkCreateFailure[] = [];
    let created = 0;
    for (const row of input.rows) {
      const failure: IBulkCreateFailure = {
        weightClass: row.weight_class ?? null,
        name: row.name,
        reason: CATEGORY_NAME_EXISTS,
      };
      if (takenNames.has(row.name.toLowerCase())) {
        failed.push(failure);
        continue;
      }
      try {
        await this.categories.save(
          this.categories.create({
            eventId,
            disciplineId: input.discipline_id,
            name: row.name,
            code: row.code ?? '',
            weightClass: row.weight_class ?? null,
            gender: input.gender ?? null,
            ageMin: input.age_min ?? null,
            ageMax: input.age_max ?? null,
            type: input.type ?? 'INDIVIDUAL',
            bracketType: input.bracket_type ?? 'SINGLE_ELIMINATION',
            maxParticipants: input.max_participants ?? null,
          }),
        );
        takenNames.add(row.name.toLowerCase());
        created += 1;
      } catch (err) {
        // 2 lô cùng lúc có thể cùng lọt qua bước kiểm tên ở trên: unique index chặn, dòng này vào `failed`.
        if (!isUniqueViolation(err)) throw err;
        failed.push(failure);
      }
    }
    return { created, failed };
  }

  // Sửa hạng mục chưa xóa, trả hạng mục sau khi sửa. Body rỗng, tuổi tối thiểu lớn hơn tối đa, loại hình đang tắt thì 400;
  // không có thì 404; theo thứ tự kiểm: đổi loại, kiểu sơ đồ, loại hình khi đã có sơ đồ 409 CATEGORY_HAS_BRACKET, đổi
  // loại hình khi đã khóa danh sách 409 CATEGORY_LOCKED, đổi loại, loại hình, giới tính, tuổi khi còn hồ sơ đăng ký
  // 409 CATEGORY_IN_USE, tên trùng hạng mục khác của giải 409.
  async updateCategory(
    id: number,
    changes: ICategoryChanges,
  ): Promise<Category> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    try {
      await this.dataSource.transaction(async (manager) => {
        const current = await lockEventOfCategory(manager, id);
        const changesBracketRules = BRACKET_BOUND_FIELDS.some(
          (field) =>
            changes[field] !== undefined && changes[field] !== current[field],
        );
        if (changesBracketRules && current.bracketState !== 'NONE') {
          throw new ConflictException('CATEGORY_HAS_BRACKET');
        }
        if (
          changes.disciplineId !== undefined &&
          changes.disciplineId !== current.disciplineId
        ) {
          // Loại hình quyết định cách thi đấu và bốc thăm: đã khóa danh sách thì không đổi nữa.
          if (current.isLocked) throw new ConflictException('CATEGORY_LOCKED');
          await assertDisciplineUsable(
            manager.getRepository(Discipline),
            changes.disciplineId,
          );
        }
        const changesRegistrationRules = REGISTRATION_BOUND_FIELDS.some(
          (field) =>
            changes[field] !== undefined && changes[field] !== current[field],
        );
        if (
          changesRegistrationRules &&
          (await countLiveRegistrations(manager, id)) > 0
        ) {
          throw new ConflictException('CATEGORY_IN_USE');
        }
        // Kiểm theo giá trị sau khi sửa: chỉ gửi tuổi tối đa thì phải so với tuổi tối thiểu đang có (và ngược lại).
        assertAgeRange(
          changes.ageMin !== undefined ? changes.ageMin : current.ageMin,
          changes.ageMax !== undefined ? changes.ageMax : current.ageMax,
        );
        if (changes.name !== undefined) {
          await assertNameFree(manager, current.eventId, changes.name, id);
        }
        // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
        await manager.update(Category, { id, deletedAt: IsNull() }, changes);
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictException(CATEGORY_NAME_EXISTS);
      throw err;
    }
    return this.getCategory(id);
  }

  // Xóa mềm hạng mục; không có thì 404, còn hồ sơ đăng ký chưa xóa thì 409 CATEGORY_IN_USE.
  async deleteCategory(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await lockEventOfCategory(manager, id);
      if ((await countLiveRegistrations(manager, id)) > 0) {
        throw new ConflictException('CATEGORY_IN_USE');
      }
      await manager.softDelete(Category, { id });
    });
  }

  // Khóa hoặc mở khóa danh sách hạng mục (gọi lại với cùng giá trị không đổi gì), trả hạng mục; không có thì 404, mở
  // khóa khi đã có sơ đồ thì 409 CATEGORY_HAS_BRACKET (sơ đồ dựng từ danh sách đã khóa).
  async setLocked(id: number, isLocked: boolean): Promise<Category> {
    await this.dataSource.transaction(async (manager) => {
      const current = await lockEventOfCategory(manager, id);
      if (!isLocked && current.bracketState !== 'NONE') {
        throw new ConflictException('CATEGORY_HAS_BRACKET');
      }
      await manager.update(Category, { id, deletedAt: IsNull() }, { isLocked });
    });
    return this.getCategory(id);
  }

  // Đọc hạng mục của giải kèm loại hình rồi sắp theo compareCategories (hạng cân là chữ nên phải sắp ở đây, không ở SQL).
  private async findSortedCategories(eventId: number): Promise<Category[]> {
    const categories = await this.categories.find({
      where: { eventId },
      relations: { discipline: true },
    });
    return categories.sort(compareCategories);
  }

  // Trả tên (chữ thường) của hạng mục chưa xóa trong giải, để so trùng không phân biệt hoa thường.
  private async findNamesInEvent(eventId: number): Promise<Set<string>> {
    const rows = await this.categories.find({
      where: { eventId },
      select: { id: true, name: true },
    });
    return new Set(rows.map((row) => row.name.toLowerCase()));
  }

  // Đếm hồ sơ cá nhân và trưởng đội chưa xóa của mọi hạng mục trong giải (tổng, CONFIRMED, PENDING) bằng một câu đọc;
  // hạng mục không có hồ sơ vẫn có dòng với số 0.
  private async countRegistrationsByCategory(
    eventId: number,
  ): Promise<Map<number, IRegistrationCounts>> {
    const rows = await this.categories
      .createQueryBuilder('category')
      // Bắt buộc có ngoặc: TypeORM nối thêm "AND registration.deletedAt IS NULL" vào điều kiện join mà không bọc ngoặc.
      .leftJoin(
        'category.registrations',
        'registration',
        '(registration.isLead IS NULL OR registration.isLead = true)',
      )
      .select('category.id', 'id')
      .addSelect('COUNT(registration.id)', 'total')
      .addSelect(
        'COUNT(registration.id) FILTER (WHERE registration.status = :confirmed)',
        'approved',
      )
      .addSelect(
        'COUNT(registration.id) FILTER (WHERE registration.status = :pending)',
        'pending',
      )
      .where('category.eventId = :eventId', { eventId })
      .setParameters({ confirmed: 'CONFIRMED', pending: 'PENDING' })
      .groupBy('category.id')
      .getRawMany<{
        id: number;
        total: string;
        approved: string;
        pending: string;
      }>();
    return new Map(
      rows.map((row) => [
        Number(row.id),
        {
          total: Number(row.total),
          approved: Number(row.approved),
          pending: Number(row.pending),
        },
      ]),
    );
  }

  // Đếm trận không BYE chưa xóa theo hạng mục (tổng, đã bắt đầu = đang đấu hoặc đã xong, đã xong) bằng một câu đọc, cho
  // mọi hạng mục của giải (`eventId`) hoặc một hạng mục (`id`).
  private async countMatchesByCategory(
    filter: { eventId: number } | { id: number },
  ): Promise<Map<number, IMatchStatusCounts>> {
    const rows = await this.categories
      .createQueryBuilder('category')
      // Có ngoặc vì TypeORM nối thêm "AND match.deletedAt IS NULL" vào điều kiện join mà không bọc ngoặc.
      .leftJoin('category.matches', 'match', '(match.status <> :bye)')
      .select('category.id', 'id')
      .addSelect('COUNT(match.id)', 'total')
      .addSelect(
        'COUNT(match.id) FILTER (WHERE match.status IN (:...started))',
        'started',
      )
      .addSelect(
        'COUNT(match.id) FILTER (WHERE match.status = :finished)',
        'finished',
      )
      .where(
        'eventId' in filter
          ? 'category.eventId = :eventId'
          : 'category.id = :id',
        filter,
      )
      .setParameters({
        bye: 'BYE',
        started: ['FIGHTING', 'FINISHED'],
        finished: 'FINISHED',
      })
      .groupBy('category.id')
      .getRawMany<{
        id: number;
        total: string;
        started: string;
        finished: string;
      }>();
    return new Map(
      rows.map((row) => [
        Number(row.id),
        {
          total: Number(row.total),
          started: Number(row.started),
          finished: Number(row.finished),
        },
      ]),
    );
  }
}

// Đọc hạng mục (không khóa) để biết giải, khóa dòng giải, rồi đọc lại hạng mục (có thể vừa bị xóa trước khi lấy được
// khóa) và trả nó; không có thì 404 CATEGORY_NOT_FOUND.
async function lockEventOfCategory(
  manager: EntityManager,
  id: number,
): Promise<Category> {
  const found = await manager.findOne(Category, {
    where: { id },
    select: { id: true, eventId: true },
  });
  if (!found) throw new NotFoundException('CATEGORY_NOT_FOUND');
  await manager.findOne(Event, {
    where: { id: found.eventId },
    lock: { mode: 'pessimistic_write' },
  });
  const category = await manager.findOne(Category, { where: { id } });
  if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
  return category;
}

// Trả số hồ sơ đăng ký chưa xóa (mọi dòng, cả thành viên đội) của hạng mục; > 0 là hạng mục đang được dùng.
async function countLiveRegistrations(
  manager: EntityManager,
  categoryId: number,
): Promise<number> {
  return manager
    .getRepository(Category)
    .createQueryBuilder('category')
    .innerJoin('category.registrations', 'registration')
    .where('category.id = :categoryId', { categoryId })
    .getCount();
}

// Báo 409 CATEGORY_NAME_EXISTS nếu giải đã có hạng mục khác (chưa xóa) trùng tên, không phân biệt hoa thường.
async function assertNameFree(
  manager: EntityManager,
  eventId: number,
  name: string,
  excludeId: number,
): Promise<void> {
  // ILike với chuỗi đã thoát ký tự đặc biệt = so bằng không phân biệt hoa thường.
  const duplicated = await manager.getRepository(Category).existsBy({
    eventId,
    name: ILike(escapeLike(name)),
    id: Not(excludeId),
  });
  if (duplicated) throw new ConflictException(CATEGORY_NAME_EXISTS);
}

// Kiểm loại hình có và đang bật: không có thì 404 DISCIPLINE_NOT_FOUND, đang tắt thì 400 DISCIPLINE_INACTIVE.
async function assertDisciplineUsable(
  disciplines: Repository<Discipline>,
  disciplineId: number,
): Promise<void> {
  const discipline = await disciplines.findOneBy({ id: disciplineId });
  if (!discipline) throw new NotFoundException('DISCIPLINE_NOT_FOUND');
  if (!discipline.isActive)
    throw new BadRequestException('DISCIPLINE_INACTIVE');
}

// Kiểm tuổi tối thiểu không lớn hơn tuổi tối đa khi có cả hai; sai thì 400 AGE_RANGE_INVALID.
function assertAgeRange(ageMin: number | null, ageMax: number | null): void {
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) {
    throw new BadRequestException('AGE_RANGE_INVALID');
  }
}

/**
 * Tiến độ thi đấu của hạng mục từ trạng thái trận (trừ BYE): sơ đồ chưa công bố hoặc chưa trận nào bắt đầu → `none`;
 * mọi trận đã xong → `finished`; còn lại (có trận đang đấu hoặc đã xong) → `live`.
 */
export function getCategoryProgress(
  bracketState: BracketState,
  counts: IMatchStatusCounts | undefined,
): CategoryProgress {
  if (bracketState !== 'PUBLISHED' || !counts || counts.started === 0) {
    return 'none';
  }
  return counts.finished === counts.total ? 'finished' : 'live';
}
