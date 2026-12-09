import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { type DataSource, QueryFailedError, type Repository } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION } from '../../common/constants';
import { Discipline } from '../disciplines/entities/discipline.entity';
import { Event } from '../events/entities/event.entity';
import { CategoriesService, getCategoryProgress } from './categories.service';
import type { BulkCreateCategoriesDto } from './dto/bulk-create-categories.dto';
import type { Category } from './entities/category.entity';

// Lỗi Postgres giả "trùng unique index", giống lỗi unique index uq_categories_event_name trả về.
function buildUniqueViolation(): QueryFailedError {
  const driverError = Object.assign(new Error('duplicate'), {
    code: POSTGRES_UNIQUE_VIOLATION,
  });
  return new QueryFailedError('INSERT', [], driverError);
}

// Dựng lô tạo hạng mục: các dòng theo tên, cùng loại hình 1, không giới hạn tuổi.
function buildBulkInput(names: string[]): BulkCreateCategoriesDto {
  return {
    discipline_id: 1,
    rows: names.map((name) => ({ name, weight_class: '60' })),
  } as BulkCreateCategoriesDto;
}

// Dựng CategoriesService với Repository giả và DataSource giả (transaction chạy thẳng hàm với `manager` giả).
// `existingNames` là tên hạng mục đã có trong giải, `discipline` là loại hình tìm thấy (null = không có), `event` là giải
// tìm thấy, `current` là hạng mục đang sửa, `registrationCount` là số hồ sơ chưa xóa của hạng mục, `countRows` là kết
// quả câu đếm hồ sơ theo hạng mục của danh sách.
function createCategoriesServiceWithMocks(options: {
  existingNames?: string[];
  discipline?: Partial<Discipline> | null;
  event?: Partial<Event> | null;
  current?: Partial<Category> | null;
  saveError?: Error;
  registrationCount?: number;
  countRows?: Record<string, number | string>[];
}) {
  const queryBuilder = {
    innerJoin: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    setParameters: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getCount: jest.fn(async () => options.registrationCount ?? 0),
    getRawMany: jest.fn(async () => options.countRows ?? []),
  };
  const categories = {
    find: jest.fn(async () =>
      (options.existingNames ?? []).map((name, index) => ({
        id: index + 1,
        name,
      })),
    ),
    create: jest.fn((fields: Partial<Category>) => fields),
    save: jest.fn(async (fields: Partial<Category>) => {
      if (options.saveError) throw options.saveError;
      return fields;
    }),
    findOne: jest.fn(async () => options.current ?? null),
    existsBy: jest.fn(async () => false),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };
  const event = options.event === undefined ? { id: 7 } : options.event;
  const events = { findOneBy: jest.fn(async () => event) };
  const disciplines = {
    findOneBy: jest.fn(async () =>
      options.discipline === undefined
        ? { id: 1, isActive: true }
        : options.discipline,
    ),
  };
  const manager = {
    findOne: jest.fn(async (entity: unknown) =>
      entity === Event ? event : (options.current ?? null),
    ),
    update: jest.fn(async () => ({ affected: 1 })),
    softDelete: jest.fn(async () => ({ affected: 1 })),
    getRepository: jest.fn((entity: unknown) =>
      entity === Discipline ? disciplines : categories,
    ),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  };
  const service = new CategoriesService(
    dataSource as unknown as DataSource,
    categories as unknown as Repository<Category>,
    events as unknown as Repository<Event>,
    disciplines as unknown as Repository<Discipline>,
  );
  return { service, categories, events, disciplines, manager, queryBuilder };
}

describe('CategoriesService.createCategories', () => {
  it('tạo hết các dòng khác tên, trả số đã tạo', async () => {
    const { service, categories } = createCategoriesServiceWithMocks({});
    const result = await service.createCategories(
      7,
      buildBulkInput(['A', 'B']),
    );
    expect(result).toEqual({ created: 2, failed: [] });
    expect(categories.save).toHaveBeenCalledTimes(2);
  });

  it('dòng trùng tên hạng mục có sẵn (không phân biệt hoa thường) vào failed, dòng khác vẫn tạo', async () => {
    const { service, categories } = createCategoriesServiceWithMocks({
      existingNames: ['Ne-Waza Nam 60kg'],
    });
    const result = await service.createCategories(
      7,
      buildBulkInput(['ne-waza nam 60KG', 'Ne-Waza Nam 66kg']),
    );
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([
      {
        weightClass: '60',
        name: 'ne-waza nam 60KG',
        reason: 'CATEGORY_NAME_EXISTS',
      },
    ]);
    expect(categories.save).toHaveBeenCalledTimes(1);
  });

  it('hai dòng trùng tên nhau trong cùng lô: dòng sau vào failed', async () => {
    const { service } = createCategoriesServiceWithMocks({});
    const result = await service.createCategories(
      7,
      buildBulkInput(['A', 'a']),
    );
    expect(result.created).toBe(1);
    expect(result.failed.map((failure) => failure.name)).toEqual(['a']);
  });

  it('unique index chặn lúc ghi (2 lô cùng lúc) thì dòng đó vào failed, không ném lỗi', async () => {
    const { service } = createCategoriesServiceWithMocks({
      saveError: buildUniqueViolation(),
    });
    const result = await service.createCategories(7, buildBulkInput(['A']));
    expect(result).toEqual({
      created: 0,
      failed: [
        { weightClass: '60', name: 'A', reason: 'CATEGORY_NAME_EXISTS' },
      ],
    });
  });

  it('giải hoặc loại hình không có → 404; loại hình đang tắt, tuổi sai → 400; không ghi gì', async () => {
    const noEvent = createCategoriesServiceWithMocks({ event: null });
    await expect(
      noEvent.service.createCategories(7, buildBulkInput(['A'])),
    ).rejects.toThrow(new NotFoundException('EVENT_NOT_FOUND'));

    const noDiscipline = createCategoriesServiceWithMocks({ discipline: null });
    await expect(
      noDiscipline.service.createCategories(7, buildBulkInput(['A'])),
    ).rejects.toThrow(new NotFoundException('DISCIPLINE_NOT_FOUND'));

    const inactive = createCategoriesServiceWithMocks({
      discipline: { id: 1, isActive: false },
    });
    await expect(
      inactive.service.createCategories(7, buildBulkInput(['A'])),
    ).rejects.toThrow(new BadRequestException('DISCIPLINE_INACTIVE'));

    const badAge = createCategoriesServiceWithMocks({});
    await expect(
      badAge.service.createCategories(7, {
        ...buildBulkInput(['A']),
        age_min: 30,
        age_max: 18,
      }),
    ).rejects.toThrow(new BadRequestException('AGE_RANGE_INVALID'));
    expect(badAge.categories.save).not.toHaveBeenCalled();
  });
});

describe('CategoriesService.updateCategory', () => {
  const lockedCategory = {
    id: 3,
    eventId: 7,
    disciplineId: 1,
    isLocked: true,
    type: 'INDIVIDUAL' as const,
    gender: 'M' as const,
    ageMin: 18,
    ageMax: null,
    bracketState: 'NONE' as const,
  };

  it('body rỗng → 400 EMPTY_UPDATE', async () => {
    const { service } = createCategoriesServiceWithMocks({
      current: lockedCategory,
    });
    await expect(service.updateCategory(3, {})).rejects.toThrow(
      new BadRequestException('EMPTY_UPDATE'),
    );
  });

  it('đổi loại hình khi đã khóa danh sách → 409 CATEGORY_LOCKED; giữ nguyên loại hình thì vẫn sửa được tên', async () => {
    const { service, manager } = createCategoriesServiceWithMocks({
      current: lockedCategory,
    });
    await expect(
      service.updateCategory(3, { disciplineId: 2 }),
    ).rejects.toThrow(new ConflictException('CATEGORY_LOCKED'));
    expect(manager.update).not.toHaveBeenCalled();
    await service.updateCategory(3, { disciplineId: 1, name: 'Tên mới' });
    expect(manager.update).toHaveBeenCalledTimes(1);
  });

  it('chỉ gửi tuổi tối đa nhỏ hơn tuổi tối thiểu đang có → 400 AGE_RANGE_INVALID', async () => {
    const { service } = createCategoriesServiceWithMocks({
      current: lockedCategory,
    });
    await expect(service.updateCategory(3, { ageMax: 10 })).rejects.toThrow(
      new BadRequestException('AGE_RANGE_INVALID'),
    );
  });

  it('tên trùng hạng mục khác của giải → 409 CATEGORY_NAME_EXISTS', async () => {
    const { service, categories } = createCategoriesServiceWithMocks({
      current: lockedCategory,
    });
    categories.existsBy.mockResolvedValueOnce(true);
    await expect(service.updateCategory(3, { name: 'Trùng' })).rejects.toThrow(
      new ConflictException('CATEGORY_NAME_EXISTS'),
    );
  });

  it('đổi giới tính khi còn hồ sơ đăng ký → 409 CATEGORY_IN_USE, không ghi; đổi tên thì vẫn được', async () => {
    const { service, manager } = createCategoriesServiceWithMocks({
      current: lockedCategory,
      registrationCount: 2,
    });
    await expect(service.updateCategory(3, { gender: 'F' })).rejects.toThrow(
      new ConflictException('CATEGORY_IN_USE'),
    );
    expect(manager.update).not.toHaveBeenCalled();
    await service.updateCategory(3, { gender: 'M', name: 'Tên mới' });
    expect(manager.update).toHaveBeenCalledTimes(1);
  });

  it('đã có sơ đồ: đổi loại hoặc kiểu sơ đồ → 409 CATEGORY_HAS_BRACKET (trước CATEGORY_IN_USE), không ghi; đổi tên vẫn được', async () => {
    const { service, manager } = createCategoriesServiceWithMocks({
      current: { ...lockedCategory, bracketState: 'DRAFT' },
      registrationCount: 2,
    });
    await expect(service.updateCategory(3, { type: 'TEAM' })).rejects.toThrow(
      new ConflictException('CATEGORY_HAS_BRACKET'),
    );
    await expect(
      service.updateCategory(3, { bracketType: 'ROUND_ROBIN' }),
    ).rejects.toThrow(new ConflictException('CATEGORY_HAS_BRACKET'));
    expect(manager.update).not.toHaveBeenCalled();
    await service.updateCategory(3, { name: 'Tên mới' });
    expect(manager.update).toHaveBeenCalledTimes(1);
  });
});

describe('CategoriesService.setLocked', () => {
  it('mở khóa khi đã có sơ đồ → 409 CATEGORY_HAS_BRACKET, không ghi; khóa lại vẫn được', async () => {
    const { service, manager } = createCategoriesServiceWithMocks({
      current: { id: 3, eventId: 7, isLocked: true, bracketState: 'PUBLISHED' },
    });
    await expect(service.setLocked(3, false)).rejects.toThrow(
      new ConflictException('CATEGORY_HAS_BRACKET'),
    );
    expect(manager.update).not.toHaveBeenCalled();
    await service.setLocked(3, true);
    expect(manager.update).toHaveBeenCalledTimes(1);
  });
});

describe('CategoriesService.deleteCategory', () => {
  it('còn hồ sơ đăng ký chưa xóa → 409 CATEGORY_IN_USE, không xóa', async () => {
    const { service, manager } = createCategoriesServiceWithMocks({
      current: { id: 3, eventId: 7 },
      registrationCount: 1,
    });
    await expect(service.deleteCategory(3)).rejects.toThrow(
      new ConflictException('CATEGORY_IN_USE'),
    );
    expect(manager.softDelete).not.toHaveBeenCalled();
  });

  it('hạng mục không có → 404 CATEGORY_NOT_FOUND', async () => {
    const { service } = createCategoriesServiceWithMocks({ current: null });
    await expect(service.deleteCategory(3)).rejects.toThrow(
      new NotFoundException('CATEGORY_NOT_FOUND'),
    );
  });
});

describe('CategoriesService.listCategories', () => {
  it('đếm chỉ hồ sơ cá nhân và trưởng đội: điều kiện join có ngoặc (TypeORM nối thêm AND deletedAt không bọc ngoặc)', async () => {
    const { service, categories, queryBuilder } =
      createCategoriesServiceWithMocks({
        existingNames: ['A', 'B'],
        countRows: [{ id: 1, total: '3', approved: '1', pending: '2' }],
      });
    const sortable = {
      disciplineId: 1,
      discipline: { displayOrder: 1 },
      gender: 'M',
      ageMin: null,
      ageMax: null,
    };
    categories.find.mockResolvedValueOnce([
      { ...sortable, id: 1, name: 'A', weightClass: '60' },
      { ...sortable, id: 2, name: 'B', weightClass: '66' },
    ] as never);
    const items = await service.listCategories(7);
    const joinCondition = queryBuilder.leftJoin.mock.calls[0][2] as string;
    expect(joinCondition.startsWith('(')).toBe(true);
    expect(joinCondition.endsWith(')')).toBe(true);
    expect(items.map((item) => item.counts)).toEqual([
      { total: 3, approved: 1, pending: 2 },
      { total: 0, approved: 0, pending: 0 },
    ]);
  });
});

describe('getCategoryProgress', () => {
  const counts = (total: number, started: number, finished: number) => ({
    total,
    started,
    finished,
  });

  it('sơ đồ chưa công bố → none dù có trận đã xong', () => {
    expect(getCategoryProgress('DRAFT', counts(3, 3, 3))).toBe('none');
  });

  it('đã công bố, chưa trận nào bắt đầu hoặc chưa có trận → none', () => {
    expect(getCategoryProgress('PUBLISHED', counts(3, 0, 0))).toBe('none');
    expect(getCategoryProgress('PUBLISHED', undefined)).toBe('none');
  });

  it('có trận đang đấu hoặc đã xong nhưng chưa xong hết → live', () => {
    expect(getCategoryProgress('PUBLISHED', counts(3, 1, 0))).toBe('live');
    expect(getCategoryProgress('PUBLISHED', counts(3, 2, 2))).toBe('live');
  });

  it('mọi trận (trừ BYE) đã xong → finished', () => {
    expect(getCategoryProgress('PUBLISHED', counts(3, 3, 3))).toBe('finished');
  });
});
