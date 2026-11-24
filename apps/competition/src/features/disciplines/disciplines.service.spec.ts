import { ConflictException, NotFoundException } from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION } from '../../common/constants';
import { DisciplinesService } from './disciplines.service';
import type { Discipline } from './entities/discipline.entity';

// Dựng DisciplinesService với Repository giả: `usedBy` là số hạng mục đang dùng loại hình id 4 (null = không có loại hình).
function createDisciplinesServiceWithMocks(options: {
  usedBy: number | null;
  saveError?: Error;
}) {
  const query = {
    leftJoin: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getRawAndEntities: jest.fn(async () =>
      options.usedBy === null
        ? { entities: [], raw: [] }
        : {
            entities: [{ id: 4 }],
            raw: [{ discipline_id: 4, used_by: String(options.usedBy) }],
          },
    ),
  };
  const disciplines = {
    createQueryBuilder: jest.fn(() => query),
    softDelete: jest.fn(async () => ({ affected: 1 })),
    create: jest.fn((fields: Partial<Discipline>) => fields),
    save: jest.fn(async (fields: Partial<Discipline>) => {
      if (options.saveError) throw options.saveError;
      return fields;
    }),
  };
  const service = new DisciplinesService(
    disciplines as unknown as Repository<Discipline>,
  );
  return { service, disciplines };
}

describe('DisciplinesService.deleteDiscipline', () => {
  it('loại hình không có → 404 DISCIPLINE_NOT_FOUND', async () => {
    const { service } = createDisciplinesServiceWithMocks({ usedBy: null });
    await expect(service.deleteDiscipline(4)).rejects.toThrow(
      new NotFoundException('DISCIPLINE_NOT_FOUND'),
    );
  });

  it('còn hạng mục đang dùng → 409 DISCIPLINE_IN_USE, không xóa', async () => {
    const { service, disciplines } = createDisciplinesServiceWithMocks({
      usedBy: 3,
    });
    await expect(service.deleteDiscipline(4)).rejects.toThrow(
      new ConflictException('DISCIPLINE_IN_USE'),
    );
    expect(disciplines.softDelete).not.toHaveBeenCalled();
  });

  it('chưa hạng mục nào dùng thì xóa mềm', async () => {
    const { service, disciplines } = createDisciplinesServiceWithMocks({
      usedBy: 0,
    });
    await service.deleteDiscipline(4);
    expect(disciplines.softDelete).toHaveBeenCalledWith({ id: 4 });
  });
});

describe('DisciplinesService.createDiscipline', () => {
  it('mã trùng loại hình chưa xóa (unique index chặn) → 409 DISCIPLINE_CODE_EXISTS', async () => {
    const driverError = Object.assign(new Error('duplicate'), {
      code: POSTGRES_UNIQUE_VIOLATION,
    });
    const { service } = createDisciplinesServiceWithMocks({
      usedBy: 0,
      saveError: new QueryFailedError('INSERT', [], driverError),
    });
    await expect(
      service.createDiscipline({ code: 'NE_WAZA', name: 'Ne-Waza' }),
    ).rejects.toThrow(new ConflictException('DISCIPLINE_CODE_EXISTS'));
  });
});
