import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION } from '../../common/constants';
import type { Discipline } from '../disciplines/entities/discipline.entity';
import type { Event } from '../events/entities/event.entity';
import { CategoriesService } from './categories.service';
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

// Dựng CategoriesService với 3 Repository giả; `existingNames` là tên hạng mục đã có trong giải, `discipline` là loại hình
// tìm thấy (null = không có), `event` là giải tìm thấy.
function createCategoriesServiceWithMocks(options: {
  existingNames?: string[];
  discipline?: Partial<Discipline> | null;
  event?: Partial<Event> | null;
  current?: Partial<Category> | null;
  saveError?: Error;
}) {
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
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const events = {
    findOneBy: jest.fn(async () =>
      options.event === undefined ? { id: 7 } : options.event,
    ),
  };
  const disciplines = {
    findOneBy: jest.fn(async () =>
      options.discipline === undefined
        ? { id: 1, isActive: true }
        : options.discipline,
    ),
  };
  const service = new CategoriesService(
    categories as unknown as Repository<Category>,
    events as unknown as Repository<Event>,
    disciplines as unknown as Repository<Discipline>,
  );
  return { service, categories, events, disciplines };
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
    ageMin: 18,
    ageMax: null,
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
    const { service, categories } = createCategoriesServiceWithMocks({
      current: lockedCategory,
    });
    await expect(
      service.updateCategory(3, { disciplineId: 2 }),
    ).rejects.toThrow(new ConflictException('CATEGORY_LOCKED'));
    expect(categories.update).not.toHaveBeenCalled();
    await service.updateCategory(3, { disciplineId: 1, name: 'Tên mới' });
    expect(categories.update).toHaveBeenCalledTimes(1);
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
});
