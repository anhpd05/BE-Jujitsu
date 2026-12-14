import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { RedisClient } from '@org/configuration/redis.module';
import type { IDayPackage } from '@org/messaging/scoring-competition.contract';
import {
  EVENT_PACKAGE_KEY,
  matchDetailKey,
  SEATS_CARRY_KEY,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import { DayPackageStore } from './day-package.store';
import type { IEventPackage } from './event-package.types';

const ENV: Record<string, unknown> = {
  WRITER_URL: 'http://scoring:3005/api/scoring/venue/',
  COMPETITION_PUBLIC_URL: 'http://competition:3002/api/competition/public',
  VENUE_API_KEY: 'k'.repeat(32),
};

// Gói một ngày giải `eventId`, một sàn với các trận id `matchIds`.
const dayPackage = (
  eventId: number,
  day: number,
  matchIds: number[] = [day * 100 + 1],
  eventName = 'Giải vô địch trẻ',
): IDayPackage =>
  ({
    event_id: eventId,
    event_name: eventName,
    day,
    date: `2026-12-${10 + day}`,
    published_at: '2026-12-01T00:00:00.000Z',
    slots: [
      {
        id: day,
        name: `Sàn ${day}`,
        start_time: '08:00',
        matches: matchIds.map((id) => ({ id, status: 'SCHEDULED' })),
      },
    ],
  }) as unknown as IDayPackage;

const eventPackage = (eventId: number, days: IDayPackage[]): IEventPackage => ({
  event_id: eventId,
  event_name: days[0].event_name,
  published_at: days[0].published_at,
  days,
});

// Lịch công khai giải 15: ngày 1 và 3 có trận, ngày 4 trống, ngày 2 không có.
const PUBLIC_SCHEDULE = {
  event: { id: 15 },
  not_published: false,
  live_match_ids: [],
  days: [
    { day: 1, date: '2026-12-12', slots: [{ matches: [{}] }] },
    { day: 3, date: '2026-12-14', slots: [{ matches: [{}] }] },
    { day: 4, date: '2026-12-15', slots: [{ matches: [] }] },
  ],
};

type Reply = { status: number; body: unknown };

function setup(env: Record<string, unknown> = ENV) {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Record<string, string>>();
  const redis = {
    get: async (key: string) => strings.get(key) ?? null,
    set: async (key: string, value: string) => strings.set(key, value),
    del: async (key: string) => Number(strings.delete(key)),
    hGet: async (key: string, field: string) =>
      hashes.get(key)?.[field] ?? null,
    sMembers: async () => [],
    // MULTI giả: gom set/del rồi chạy hết lúc exec.
    multi: () => {
      const ops: (() => unknown)[] = [];
      const tx = {
        set: (key: string, value: string) => {
          ops.push(() => strings.set(key, value));
          return tx;
        },
        del: (key: string) => {
          ops.push(() => strings.delete(key));
          return tx;
        },
        exec: async () => ops.map((op) => op()),
      };
      return tx;
    },
  } as unknown as RedisClient;
  const config = {
    get: (name: string) => env[name],
    getOrThrow: (name: string) => env[name],
  } as unknown as ConfigService;
  return {
    strings,
    hashes,
    store: new DayPackageStore(redis, config),
  };
}

// fetch giả: `/schedule` → lịch công khai; `day-package?…&day=N` → `days[N]` (thiếu thì 404 DAY_NOT_FOUND).
function mockFetch(schedule: Reply, days: Record<number, Reply>) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input: string | URL | Request) => {
      const url = String(input);
      const reply = url.endsWith('/schedule')
        ? schedule
        : (days[Number(new URL(url).searchParams.get('day'))] ?? {
            status: 404,
            body: { code: 'DAY_NOT_FOUND' },
          });
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
      });
    });
}

const ok = (body: unknown): Reply => ({ status: 200, body });

// Lỗi HTTP Nest: mã HTTP và mã lỗi (message).
async function httpError(promise: Promise<unknown>) {
  const err = (await promise.then(
    () => {
      throw new Error('không ném lỗi');
    },
    (e: unknown) => e,
  )) as HttpException;
  return { status: err.getStatus(), code: err.message };
}

describe('DayPackageStore.pullEvent (bàn bấm "Tải lịch")', () => {
  afterEach(() => jest.restoreAllMocks());

  it('kéo đúng các ngày có trận trong lịch công khai, kèm khóa sân; chưa ghi Redis', async () => {
    const { strings, store } = setup();
    const fetchMock = mockFetch(ok(PUBLIC_SCHEDULE), {
      1: ok(dayPackage(15, 1)),
      3: ok(dayPackage(15, 3)),
    });
    const pulled = await store.pullEvent(15);
    expect(pulled.days.map((d) => d.day)).toEqual([1, 3]);
    expect(pulled.event_id).toBe(15);
    const writerCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/day-package'),
    );
    expect(writerCalls.map(([url]) => String(url)).sort()).toEqual([
      'http://scoring:3005/api/scoring/venue/day-package?eventId=15&day=1',
      'http://scoring:3005/api/scoring/venue/day-package?eventId=15&day=3',
    ]);
    expect(writerCalls[0][1]?.headers).toEqual({
      'x-venue-key': ENV.VENUE_API_KEY,
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://competition:3002/api/competition/public/events/15/schedule',
    );
    expect(strings.has(EVENT_PACKAGE_KEY)).toBe(false);
  });

  it('writer báo ngày chưa công bố → bỏ ngày đó', async () => {
    const { store } = setup();
    mockFetch(ok(PUBLIC_SCHEDULE), {
      1: ok(dayPackage(15, 1)),
      3: { status: 409, body: { code: 'DAY_NOT_PUBLISHED' } },
    });
    expect((await store.pullEvent(15)).days.map((d) => d.day)).toEqual([1]);
  });

  it('lịch công khai 404 (giải ẩn) → 404 EVENT_NOT_FOUND', async () => {
    const { store } = setup();
    mockFetch({ status: 404, body: { code: 'EVENT_NOT_FOUND' } }, {});
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 404,
      code: 'EVENT_NOT_FOUND',
    });
  });

  it('giải chưa công bố lịch → 409 EVENT_HAS_NO_PUBLISHED_DAY', async () => {
    const { store } = setup();
    mockFetch(ok({ ...PUBLIC_SCHEDULE, not_published: true, days: [] }), {});
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 409,
      code: 'EVENT_HAS_NO_PUBLISHED_DAY',
    });
  });

  it('writer từ chối khóa sân (401) → 503 SCHEDULE_UNREACHABLE', async () => {
    const { store } = setup();
    mockFetch(ok(PUBLIC_SCHEDULE), {
      1: { status: 401, body: { code: 'VENUE_KEY_INVALID' } },
      3: ok(dayPackage(15, 3)),
    });
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 503,
      code: 'SCHEDULE_UNREACHABLE',
    });
  });

  it('quá hạn (fetch ném TimeoutError) → 503 SCHEDULE_UNREACHABLE', async () => {
    const { store } = setup();
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 503,
      code: 'SCHEDULE_UNREACHABLE',
    });
  });

  it('writer trả gói sai ngày → 503 SCHEDULE_UNREACHABLE', async () => {
    const { store } = setup();
    mockFetch(ok(PUBLIC_SCHEDULE), {
      1: ok(dayPackage(15, 2)),
      3: ok(dayPackage(15, 3)),
    });
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 503,
      code: 'SCHEDULE_UNREACHABLE',
    });
  });
});

describe('DayPackageStore.pullEvent: gói sai hình dạng lồng nhau', () => {
  it('writer trả slots[] thiếu matches → 503 SCHEDULE_UNREACHABLE, Redis không đổi', async () => {
    const { store, strings } = setup();
    strings.set(EVENT_PACKAGE_KEY, 'lich-cu');
    mockFetch(ok(PUBLIC_SCHEDULE), {
      1: ok({ ...dayPackage(15, 1), slots: [{}] }),
      3: ok(dayPackage(15, 3)),
    });
    expect(await httpError(store.pullEvent(15))).toEqual({
      status: 503,
      code: 'SCHEDULE_UNREACHABLE',
    });
    expect([...strings.entries()]).toEqual([[EVENT_PACKAGE_KEY, 'lich-cu']]);
  });
});

describe('DayPackageStore đọc lịch', () => {
  it('day theo giải và ngày, dayOf theo trận, eventId', async () => {
    const { store } = setup();
    await store.save(eventPackage(15, [dayPackage(15, 1), dayPackage(15, 3)]));
    expect((await store.day(15, 3))?.day).toBe(3);
    expect(await store.day(99, 1)).toBeNull();
    expect(await store.day(15, 2)).toBeNull();
    expect((await store.dayOf(301))?.day).toBe(3);
    expect(await store.dayOf(999)).toBeNull();
    expect(await store.eventId()).toBe(15);
  });
});

describe('DayPackageStore nạp file lúc khởi động (laptop)', () => {
  // File tạm chứa gói `pkg`; trả env có DAY_PACKAGE_FILE trỏ tới file đó.
  function envWithFile(pkg: IDayPackage, eventId = 15) {
    const dir = mkdtempSync(join(tmpdir(), 'venue-'));
    const file = join(dir, 'day-package.json');
    writeFileSync(file, JSON.stringify(pkg));
    return { ...ENV, DAY_PACKAGE_FILE: file, EVENT_ID: eventId };
  }

  it('cùng giải: ghép ngày của file, giữ các ngày bàn đã tải', async () => {
    const fileDay = dayPackage(15, 1, [101, 102]);
    const { strings, store } = setup(envWithFile(fileDay));
    strings.set(
      EVENT_PACKAGE_KEY,
      JSON.stringify(eventPackage(15, [dayPackage(15, 1), dayPackage(15, 3)])),
    );
    await store.onModuleInit();
    const stored = await store.get();
    expect(stored?.days.map((d) => d.day)).toEqual([1, 3]);
    expect(stored?.days[0]).toEqual(fileDay);
  });

  it('Redis giữ giải khác và đang chấm dở trận không có trong file → giữ nguyên Redis', async () => {
    const { strings, hashes, store } = setup(envWithFile(dayPackage(15, 1)));
    const otherEvent = eventPackage(9, [dayPackage(9, 2, [901])]);
    strings.set(EVENT_PACKAGE_KEY, JSON.stringify(otherEvent));
    strings.set(SLOT_MATCH_KEY, '901');
    hashes.set(matchDetailKey(901), { status: 'LIVE' });
    await store.onModuleInit();
    expect(await store.eventId()).toBe(9);
  });

  it('cùng giải mà ngày trong file không còn trận đang chấm dở → giữ nguyên Redis', async () => {
    const { strings, hashes, store } = setup(
      envWithFile(dayPackage(15, 1, [102])),
    );
    const held = eventPackage(15, [dayPackage(15, 1, [101, 102])]);
    strings.set(EVENT_PACKAGE_KEY, JSON.stringify(held));
    strings.set(SLOT_MATCH_KEY, '101');
    hashes.set(matchDetailKey(101), { status: 'LIVE' });
    await store.onModuleInit();
    expect(JSON.parse(strings.get(EVENT_PACKAGE_KEY) ?? 'null')).toEqual(held);
  });

  it('đổi sang giải của file khi trận trên sàn đã có kết quả → bỏ con trỏ sàn và ghế chờ', async () => {
    const { strings, hashes, store } = setup(envWithFile(dayPackage(15, 1)));
    strings.set(
      EVENT_PACKAGE_KEY,
      JSON.stringify(eventPackage(9, [dayPackage(9, 2, [901])])),
    );
    strings.set(SLOT_MATCH_KEY, '901');
    strings.set(SEATS_CARRY_KEY, '[]');
    hashes.set(matchDetailKey(901), { status: 'ENDED' });
    await store.onModuleInit();
    expect(await store.eventId()).toBe(15);
    expect(strings.has(SLOT_MATCH_KEY)).toBe(false);
    expect(strings.has(SEATS_CARRY_KEY)).toBe(false);
  });

  it('chưa có file: Redis giữ giải khác thì bỏ (kèm con trỏ sàn, ghế chờ), trừ khi đang chấm dở trận của giải đó', async () => {
    const missingFile = {
      ...ENV,
      DAY_PACKAGE_FILE: join(
        mkdtempSync(join(tmpdir(), 'venue-')),
        'khong-co-file.json',
      ),
      EVENT_ID: 15,
    };
    const otherEvent = JSON.stringify(
      eventPackage(9, [dayPackage(9, 2, [901])]),
    );

    const live = setup(missingFile);
    live.strings.set(EVENT_PACKAGE_KEY, otherEvent);
    live.strings.set(SLOT_MATCH_KEY, '901');
    live.hashes.set(matchDetailKey(901), { status: 'LIVE' });
    await live.store.onModuleInit();
    expect(await live.store.eventId()).toBe(9);
    expect(live.strings.get(SLOT_MATCH_KEY)).toBe('901');

    const ended = setup(missingFile);
    ended.strings.set(EVENT_PACKAGE_KEY, otherEvent);
    ended.strings.set(SLOT_MATCH_KEY, '901');
    ended.strings.set(SEATS_CARRY_KEY, '[]');
    ended.hashes.set(matchDetailKey(901), { status: 'ENDED' });
    await ended.store.onModuleInit();
    expect(ended.strings.has(EVENT_PACKAGE_KEY)).toBe(false);
    expect(ended.strings.has(SLOT_MATCH_KEY)).toBe(false);
    expect(ended.strings.has(SEATS_CARRY_KEY)).toBe(false);
  });

  it('Redis trống: lịch là giải của file, 1 ngày', async () => {
    const { store } = setup(envWithFile(dayPackage(15, 1)));
    await store.onModuleInit();
    const stored = await store.get();
    expect(stored?.event_id).toBe(15);
    expect(stored?.days).toHaveLength(1);
  });

  it('file là giải khác EVENT_ID → lỗi, app dừng', async () => {
    const { store } = setup(envWithFile(dayPackage(15, 1), 11));
    await expect(store.onModuleInit()).rejects.toThrow('khác EVENT_ID=11');
  });
});
