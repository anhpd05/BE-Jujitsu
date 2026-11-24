import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import { POSTGRES_UNIQUE_VIOLATION } from '../../common/constants';
import { ClubsService } from './clubs.service';
import type { Club } from './entities/club.entity';

// Dựng ClubsService với Repository giả: `club` là CLB tìm thấy (null = không có), `athleteCount` là số VĐV chưa xóa
// của CLB đó, `saveError` (nếu có) làm lệnh ghi thất bại.
function createClubsServiceWithMocks(options: {
  club?: Partial<Club> | null;
  athleteCount?: number;
  saveError?: Error;
}) {
  const countQuery = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getCount: jest.fn(async () => options.athleteCount ?? 0),
  };
  const clubs = {
    findOneBy: jest.fn(async () => options.club ?? null),
    create: jest.fn((fields: Partial<Club>) => fields),
    save: jest.fn(async (fields: Partial<Club>) => {
      if (options.saveError) throw options.saveError;
      return fields;
    }),
    update: jest.fn(async () => {
      if (options.saveError) throw options.saveError;
      return { affected: 1 };
    }),
    softDelete: jest.fn(async () => ({ affected: 1 })),
    createQueryBuilder: jest.fn(() => countQuery),
  };
  const service = new ClubsService(clubs as unknown as Repository<Club>);
  return { service, clubs };
}

// Lỗi Postgres giả "trùng unique index", giống lỗi unique index uq_clubs_short_name_ci trả về.
function buildUniqueViolation(): QueryFailedError {
  const driverError = Object.assign(new Error('duplicate'), {
    code: POSTGRES_UNIQUE_VIOLATION,
  });
  return new QueryFailedError('INSERT', [], driverError);
}

describe('ClubsService.deleteClub', () => {
  it('CLB không có → 404 CLUB_NOT_FOUND', async () => {
    const { service } = createClubsServiceWithMocks({ club: null });
    await expect(service.deleteClub(1)).rejects.toThrow(
      new NotFoundException('CLUB_NOT_FOUND'),
    );
  });

  it('còn VĐV chưa xóa → 409 CLUB_IN_USE, không xóa (xóa mềm không bị khóa ngoại chặn nên phải kiểm ở đây)', async () => {
    const { service, clubs } = createClubsServiceWithMocks({
      club: { id: 1 },
      athleteCount: 2,
    });
    await expect(service.deleteClub(1)).rejects.toThrow(
      new ConflictException('CLUB_IN_USE'),
    );
    expect(clubs.softDelete).not.toHaveBeenCalled();
  });

  it('không còn VĐV thì xóa mềm', async () => {
    const { service, clubs } = createClubsServiceWithMocks({
      club: { id: 1 },
      athleteCount: 0,
    });
    await service.deleteClub(1);
    expect(clubs.softDelete).toHaveBeenCalledWith({ id: 1 });
  });
});

describe('ClubsService.createClub, updateClub', () => {
  it('tên viết tắt trùng (unique index chặn) → 409 CLUB_SHORT_NAME_EXISTS ở cả thêm và sửa', async () => {
    const { service } = createClubsServiceWithMocks({
      saveError: buildUniqueViolation(),
    });
    await expect(service.createClub({ name: 'CLB A' })).rejects.toThrow(
      new ConflictException('CLUB_SHORT_NAME_EXISTS'),
    );
    await expect(service.updateClub(1, { shortName: 'HNI' })).rejects.toThrow(
      new ConflictException('CLUB_SHORT_NAME_EXISTS'),
    );
  });

  it('trường chữ không gửi thì lưu chuỗi rỗng (không phải null)', async () => {
    const { service, clubs } = createClubsServiceWithMocks({});
    await service.createClub({ name: 'CLB A' });
    expect(clubs.create).toHaveBeenCalledWith({
      name: 'CLB A',
      shortName: '',
      city: '',
      contactName: '',
      contactPhone: '',
      email: '',
    });
  });

  it('sửa với body rỗng → 400 EMPTY_UPDATE', async () => {
    const { service } = createClubsServiceWithMocks({});
    await expect(service.updateClub(1, {})).rejects.toThrow(
      new BadRequestException('EMPTY_UPDATE'),
    );
  });
});
