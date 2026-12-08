import { BadRequestException, ConflictException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { Athlete } from '../athletes/entities/athlete.entity';
import { Category } from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import type { Registration } from './entities/registration.entity';
import {
  checkAthleteEligibility,
  RegistrationsService,
  toAthleteSnapshot,
} from './registrations.service';
import type { IAthleteSnapshot } from './types/registrations.types';

// Giải bắt đầu giữa năm 2026 (giờ Việt Nam vẫn là 2026).
const EVENT_START_2026 = new Date('2026-06-01T02:00:00Z');

describe('checkAthleteEligibility', () => {
  const open = { gender: null, ageMin: null, ageMax: null };

  it('hạng mục nam, VĐV nữ → GENDER_MISMATCH', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'F', dob: '2000-01-01' },
        { ...open, gender: 'M' },
        EVENT_START_2026,
      ),
    ).toBe('GENDER_MISMATCH');
  });

  it('hạng mục không giới hạn giới tính, VĐV nữ → đạt', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'F', dob: '2000-01-01' },
        open,
        EVENT_START_2026,
      ),
    ).toBeNull();
  });

  it('hạng mục có tuổi tối đa, VĐV chưa có ngày sinh → ATHLETE_DOB_REQUIRED', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: null },
        { ...open, ageMax: 17 },
        EVENT_START_2026,
      ),
    ).toBe('ATHLETE_DOB_REQUIRED');
  });

  it('hạng mục không giới hạn tuổi, VĐV chưa có ngày sinh → đạt', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: null },
        open,
        EVENT_START_2026,
      ),
    ).toBeNull();
  });

  it('tuổi đúng bằng tuổi tối thiểu và đúng bằng tuổi tối đa → đạt (tuổi = năm giải − năm sinh, không xét sinh nhật)', () => {
    const range = { ...open, ageMin: 16, ageMax: 17 };
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: '2010-12-31' },
        range,
        EVENT_START_2026,
      ),
    ).toBeNull();
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: '2009-12-31' },
        range,
        EVENT_START_2026,
      ),
    ).toBeNull();
  });

  it('tuổi lớn hơn tuổi tối đa 1 → AGE_OUT_OF_RANGE', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: '2008-01-01' },
        { ...open, ageMin: 16, ageMax: 17 },
        EVENT_START_2026,
      ),
    ).toBe('AGE_OUT_OF_RANGE');
  });

  it('giải bắt đầu 2026-12-31T18:00Z (đã là 2027 ở Việt Nam): VĐV sinh 2009, hạng mục từ 18 tuổi → đạt', () => {
    expect(
      checkAthleteEligibility(
        { gender: 'M', dob: '2009-05-01' },
        { ...open, ageMin: 18 },
        new Date('2026-12-31T18:00:00Z'),
      ),
    ).toBeNull();
  });
});

// Hồ sơ gốc của VĐV dùng trong các ca dưới.
function buildAthlete(id: number, fullName: string): Athlete {
  return {
    id,
    clubId: 1,
    fullName,
    gender: 'M',
    dob: '2000-01-01',
    cccd: '001200000001',
    cccdFront: null,
    cccdBack: null,
    avatar: 'https://example.vn/a.jpg',
    isActive: true,
  } as Athlete;
}

// Dựng RegistrationsService với DataSource giả: transaction chạy thẳng hàm với `manager` giả. `registration` là hồ sơ
// đọc theo id, `teamRows` là các dòng (trưởng đội + thành viên, kèm VĐV) khi duyệt.
function createServiceWithMocks(options: {
  registration: Partial<Registration>;
  teamRows?: Partial<Registration>[];
  category?: Partial<Category>;
}) {
  const event = { id: 7, status: 'UPCOMING', startTime: EVENT_START_2026 };
  const manager = {
    findOne: jest.fn(async (entity: unknown) =>
      entity === Event ? event : options.registration,
    ),
    findOneOrFail: jest.fn(async (entity: unknown) =>
      entity === Category
        ? {
            id: 3,
            isLocked: false,
            gender: null,
            ageMin: null,
            ageMax: null,
            ...options.category,
          }
        : buildAthlete(1, 'Gốc'),
    ),
    find: jest.fn(async () => options.teamRows ?? []),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  };
  const service = new RegistrationsService(
    dataSource as unknown as DataSource,
    {} as Repository<Registration>,
    {} as Repository<Event>,
  );
  return { service, manager };
}

// Các lần gọi manager.update có ghi cột snapshot: [id, snapshot].
function snapshotUpdates(update: jest.Mock): [number, IAthleteSnapshot][] {
  return update.mock.calls
    .filter((call) => 'snapshot' in call[2])
    .map((call) => [call[1].id, call[2].snapshot]);
}

describe('RegistrationsService: bản chụp hồ sơ VĐV', () => {
  it('duyệt hồ sơ đội chưa có bản chụp: chụp đủ 7 trường cho trưởng đội và từng thành viên', async () => {
    const lead = buildAthlete(1, 'Trưởng đội');
    const member = buildAthlete(2, 'Thành viên');
    const { service, manager } = createServiceWithMocks({
      registration: {
        id: 10,
        eventId: 7,
        categoryId: 3,
        status: 'PENDING',
        isLead: true,
      },
      teamRows: [
        { id: 10, athleteId: 1, athlete: lead, snapshot: null },
        { id: 11, athleteId: 2, athlete: member, snapshot: null },
      ],
    });
    await service.approveRegistration(10);
    expect(snapshotUpdates(manager.update)).toEqual([
      [10, toAthleteSnapshot(lead)],
      [11, toAthleteSnapshot(member)],
    ]);
    expect(toAthleteSnapshot(lead)).toEqual({
      full_name: 'Trưởng đội',
      gender: 'M',
      dob: '2000-01-01',
      cccd: '001200000001',
      cccd_front_url: null,
      cccd_back_url: null,
      avatar_url: 'https://example.vn/a.jpg',
    });
  });

  it('duyệt lại hồ sơ đã loại có sẵn bản chụp: giữ bản chụp cũ (BTC có thể đã sửa)', async () => {
    const edited = {
      ...toAthleteSnapshot(buildAthlete(1, 'Gốc')),
      full_name: 'Tên BTC sửa',
    };
    const { service, manager } = createServiceWithMocks({
      registration: {
        id: 10,
        eventId: 7,
        categoryId: 3,
        status: 'DISQUALIFIED',
        isLead: null,
      },
      teamRows: [
        {
          id: 10,
          athleteId: 1,
          athlete: buildAthlete(1, 'Gốc'),
          snapshot: edited,
        },
      ],
    });
    await service.approveRegistration(10);
    expect(snapshotUpdates(manager.update)).toEqual([]);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { status: 'CONFIRMED' },
    );
  });

  it('sửa bản chụp: hồ sơ chưa duyệt → 409; đã duyệt thì đè trường gửi lên, giữ trường khác; sai giới tính → 400', async () => {
    const stored = toAthleteSnapshot(buildAthlete(1, 'Gốc'));
    const pending = createServiceWithMocks({
      registration: { id: 10, eventId: 7, status: 'PENDING', isLead: null },
    });
    await expect(
      pending.service.updateSnapshot(10, { full_name: 'Mới' }),
    ).rejects.toThrow(new ConflictException('REGISTRATION_STATUS_INVALID'));

    const confirmed = createServiceWithMocks({
      registration: {
        id: 10,
        eventId: 7,
        categoryId: 3,
        status: 'CONFIRMED',
        isLead: null,
        snapshot: stored,
      },
      category: { gender: 'M' },
    });
    await confirmed.service.updateSnapshot(10, {
      full_name: 'Tên mới',
      dob: null,
      cccd: undefined,
    });
    expect(snapshotUpdates(confirmed.manager.update)).toEqual([
      [10, { ...stored, full_name: 'Tên mới', dob: null }],
    ]);

    await expect(
      confirmed.service.updateSnapshot(10, { full_name: 'X', gender: 'F' }),
    ).rejects.toThrow(new BadRequestException('GENDER_MISMATCH'));
  });
});
