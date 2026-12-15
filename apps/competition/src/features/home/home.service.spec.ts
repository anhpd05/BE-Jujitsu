import { NotFoundException } from '@nestjs/common';
import { type Model, Types } from 'mongoose';
import type { FindOneOptions, FindOperator, Repository } from 'typeorm';
import type { Announcement } from '../announcements/schemas/announcement.schema';
import type { AthleteProfilesService } from '../athlete-profiles/athlete-profiles.service';
import type { IAthleteProfile } from '../athlete-profiles/types/athlete-profiles.types';
import type { Event } from '../events/entities/event.entity';
import type { Registration } from '../registrations/entities/registration.entity';
import type { ResultsService } from '../results/results.service';
import type {
  IEventResults,
  IMedalist,
  IMedalTallyRow,
  IPodium,
} from '../results/types/results.types';
import type { Video } from '../videos/schemas/video.schema';
import { HomeService } from './home.service';

const DAY_MS = 24 * 60 * 60 * 1000;

// Query Mongo giả: sort, limit trả lại chính nó để nối chuỗi.
interface IMongoQueryMock {
  sort: jest.Mock<IMongoQueryMock, []>;
  limit: jest.Mock<IMongoQueryMock, []>;
  lean: jest.Mock<Promise<unknown[]>, []>;
}

// Chuỗi query Mongo giả: find().sort().limit().lean() trả `rows`; `fails` = ném lỗi ở lean().
function mongoQuery(rows: unknown[], fails?: boolean): IMongoQueryMock {
  const query: IMongoQueryMock = {
    sort: jest.fn(() => query),
    limit: jest.fn(() => query),
    lean: jest.fn(async () => {
      if (fails) throw new Error('mongo down');
      return rows;
    }),
  };
  return query;
}

// Lọc giải giả theo where của findOne (isPublic, status, startTime >= …) và sắp theo order, như Postgres làm.
function findEvent(events: Partial<Event>[], options: FindOneOptions<Event>) {
  const where = options.where as Record<string, unknown>;
  const startFrom = where.startTime as FindOperator<Date> | undefined;
  const matched = events.filter(
    (e) =>
      e.isPublic === where.isPublic &&
      e.status === where.status &&
      (!startFrom ||
        (e.startTime as Date).getTime() >= startFrom.value.getTime()),
  );
  const direction =
    (options.order as Record<string, string>).startTime === 'ASC' ? 1 : -1;
  matched.sort(
    (a, b) =>
      direction *
      ((a.startTime as Date).getTime() - (b.startTime as Date).getTime()),
  );
  return matched[0] ?? null;
}

// Dựng HomeService với Repository, service và Model Mongo giả. `events` là bảng giải; `results` là kết quả giải
// ENDED (hoặc lỗi ném ra); `profile` là hồ sơ VĐV nổi bật (hoặc lỗi ném ra).
function createHomeServiceWithMocks(options: {
  events: Partial<Event>[];
  results?: IEventResults | Error;
  profile?: IAthleteProfile | Error;
  videos?: unknown[];
  videosFail?: boolean;
  news?: unknown[];
}) {
  const events = {
    find: jest.fn(async () =>
      options.events.filter((e) => e.isPublic).map((e) => ({ id: e.id })),
    ),
    findOne: jest.fn(async (findOptions: FindOneOptions<Event>) =>
      findEvent(options.events, findOptions),
    ),
  };
  const registrations = {
    findOne: jest.fn(async () => ({ id: 500, athleteId: 41 })),
  };
  const results = {
    getPublicResults: jest.fn(async () => {
      if (options.results instanceof Error) throw options.results;
      return options.results ?? resultsWith([], []);
    }),
  };
  const profiles = {
    getProfile: jest.fn(async () => {
      if (options.profile instanceof Error) throw options.profile;
      return options.profile ?? SPOTLIGHT_PROFILE;
    }),
  };
  const videos = {
    find: jest.fn(() => mongoQuery(options.videos ?? [], options.videosFail)),
  };
  const announcements = {
    find: jest.fn(() => mongoQuery(options.news ?? [])),
  };
  const service = new HomeService(
    events as unknown as Repository<Event>,
    registrations as unknown as Repository<Registration>,
    results as unknown as ResultsService,
    profiles as unknown as AthleteProfilesService,
    videos as unknown as Model<Video>,
    announcements as unknown as Model<Announcement>,
  );
  return {
    service,
    events,
    registrations,
    results,
    profiles,
    videos,
    announcements,
  };
}

function resultsWith(
  podiums: Partial<IPodium>[],
  tally: Partial<IMedalTallyRow>[],
): IEventResults {
  return {
    categoryCount: podiums.length,
    podiums: podiums as IPodium[],
    tally: tally as IMedalTallyRow[],
    unsupported: [],
    walkovers: [],
  };
}

function eventAt(
  id: number,
  status: Event['status'],
  startTime: Date,
  isPublic = true,
): Partial<Event> {
  return { id, name: `Giải ${id}`, status, startTime, isPublic };
}

const GOLD: IMedalist = {
  registrationId: 500,
  name: 'Nguyễn Văn An',
  unit: 'CLB Hải Châu',
  unitId: 3,
  year: '2000',
};

// Hồ sơ có CCCD, ngày sinh trong entity: service phải chỉ lấy trường công khai.
const SPOTLIGHT_PROFILE = {
  athlete: {
    id: 41,
    fullName: 'Nguyễn Văn An',
    club: { name: 'CLB Hải Châu' },
    avatar: null,
    cccd: '001200000000',
    dob: '2000-01-01',
  },
  career: [
    {
      // 18:00 UTC ngày 31/12/2024 là 01:00 ngày 1/1/2025 giờ VN → năm thi đầu 2025.
      registration: { event: { startTime: new Date('2024-12-31T18:00:00Z') } },
      medal: 'GOLD',
      matches: [{ status: 'FINISHED' }, { status: 'FINISHED' }],
    },
    {
      registration: { event: { startTime: new Date('2026-12-05T01:00:00Z') } },
      medal: 'GOLD',
      matches: [{ status: 'FINISHED' }, { status: 'SCHEDULED' }],
    },
    {
      registration: { event: { startTime: new Date('2026-06-01T01:00:00Z') } },
      medal: 'SILVER',
      matches: [{ status: 'FINISHED' }],
    },
  ],
} as unknown as IAthleteProfile;

const ENDED = eventAt(9, 'ENDED', new Date(Date.now() - 10 * DAY_MS));
const TALLY_5 = [1, 2, 3, 4, 5].map((n) => ({
  unitId: n,
  name: `CLB ${n}`,
  shortName: `C${n}`,
  gold: 6 - n,
  silver: 0,
  bronze: 0,
}));

describe('HomeService.getHomeFeed', () => {
  it('giải sắp tới: ưu tiên giải LIVE, rồi UPCOMING tương lai, không trả UPCOMING đã qua ngày', async () => {
    const past = eventAt(1, 'UPCOMING', new Date(Date.now() - 5 * DAY_MS));
    const future = eventAt(2, 'UPCOMING', new Date(Date.now() + 30 * DAY_MS));
    const later = eventAt(3, 'UPCOMING', new Date(Date.now() + 60 * DAY_MS));
    const live = eventAt(4, 'LIVE', new Date(Date.now() - DAY_MS));
    const hiddenLive = eventAt(5, 'LIVE', new Date(), false);

    const withLive = createHomeServiceWithMocks({
      events: [past, future, live, hiddenLive],
    });
    expect((await withLive.service.getHomeFeed()).upcomingEvent?.id).toBe(4);

    const noLive = createHomeServiceWithMocks({
      events: [past, later, future, hiddenLive],
    });
    expect((await noLive.service.getHomeFeed()).upcomingEvent?.id).toBe(2);

    const onlyPast = createHomeServiceWithMocks({ events: [past] });
    expect((await onlyPast.service.getHomeFeed()).upcomingEvent).toBeNull();
  });

  it('tổng kết giải ENDED lấy 3 CLB đầu; VĐV nổi bật là HCV của hạng mục đầu tiên có vàng, chỉ trường công khai', async () => {
    const { service, registrations, results } = createHomeServiceWithMocks({
      events: [ENDED],
      results: resultsWith(
        [
          { categoryId: 1, gold: null },
          { categoryId: 2, gold: GOLD },
        ],
        TALLY_5,
      ),
    });
    const feed = await service.getHomeFeed();

    expect(results.getPublicResults).toHaveBeenCalledWith(9);
    expect(feed.recap?.event.id).toBe(9);
    expect(feed.recap?.standings.map((r) => r.shortName)).toEqual([
      'C1',
      'C2',
      'C3',
    ]);
    expect(registrations.findOne).toHaveBeenCalledWith({
      where: { id: 500 },
      withDeleted: true,
    });
    expect(feed.spotlight).toEqual({
      id: 41,
      fullName: 'Nguyễn Văn An',
      clubName: 'CLB Hải Châu',
      avatarUrl: null,
      goldMedals: 2,
      finishedMatches: 4,
      firstYear: 2025,
    });
  });

  it('hồ sơ VĐV nổi bật 404 thì bỏ VĐV, vẫn giữ tổng kết giải', async () => {
    const { service } = createHomeServiceWithMocks({
      events: [ENDED],
      results: resultsWith([{ categoryId: 2, gold: GOLD }], TALLY_5),
      profile: new NotFoundException('ATHLETE_NOT_FOUND'),
    });
    const feed = await service.getHomeFeed();

    expect(feed.spotlight).toBeNull();
    expect(feed.recap?.standings).toHaveLength(3);
  });

  it('video lỗi thì trả mảng rỗng, phần khác vẫn có và lần sau tải lại (không cache bản lỗi)', async () => {
    const future = eventAt(2, 'UPCOMING', new Date(Date.now() + DAY_MS));
    const mocks = createHomeServiceWithMocks({
      events: [future],
      videosFail: true,
    });
    const feed = await mocks.service.getHomeFeed();

    expect(feed.featuredVideos).toEqual([]);
    expect(feed.upcomingEvent?.id).toBe(2);
    await mocks.service.getHomeFeed();
    expect(mocks.events.find).toHaveBeenCalledTimes(2);
  });

  it('video chỉ lấy loại không gắn giải hoặc gắn giải công khai (giải ẩn không lọt)', async () => {
    const { service, events, videos } = createHomeServiceWithMocks({
      events: [
        eventAt(9, 'ENDED', new Date(), true),
        eventAt(10, 'UPCOMING', new Date(), false),
      ],
    });
    await service.getHomeFeed();

    expect(events.find).toHaveBeenCalledWith({
      where: { isPublic: true },
      select: { id: true },
    });
    expect(videos.find).toHaveBeenCalledWith({
      isFeatured: true,
      isActive: true,
      deletedAt: null,
      $or: [{ eventId: null }, { eventId: { $in: [9] } }],
    });
  });

  it('không có giải công khai thì tin là mảng rỗng và không hỏi Mongo', async () => {
    const { service, announcements } = createHomeServiceWithMocks({
      events: [eventAt(10, 'UPCOMING', new Date(), false)],
    });
    const feed = await service.getHomeFeed();

    expect(feed.news).toEqual([]);
    expect(announcements.find).not.toHaveBeenCalled();
  });

  it('nhiều request cùng lúc chỉ tải một lần; trong 60 giây không query lại', async () => {
    const news = [{ _id: new Types.ObjectId(), eventId: 9, title: 'Tin' }];
    const { service, events } = createHomeServiceWithMocks({
      events: [ENDED],
      news,
    });
    const [first, second] = await Promise.all([
      service.getHomeFeed(),
      service.getHomeFeed(),
    ]);
    expect(first).toBe(second);
    expect(events.find).toHaveBeenCalledTimes(1);

    await service.getHomeFeed();
    expect(events.find).toHaveBeenCalledTimes(1);
    expect(first.news).toEqual(news);
  });
});
