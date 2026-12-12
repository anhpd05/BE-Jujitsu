import type { ConfigService } from '@nestjs/config';
import type { RedisClient } from '@org/configuration/redis.module';
import { DAY_PACKAGE_KEY } from '../../common/constants';
import { DayPackageStore } from './day-package.store';

const ENV: Record<string, unknown> = {
  EVENT_ID: 14,
  EVENT_DAY: 1,
  WRITER_URL: 'http://scoring:3005/api/scoring/venue/',
  VENUE_API_KEY: 'k'.repeat(32),
};

function setup(reply: { status: number; body: unknown }) {
  const keys = new Map<string, string>();
  const redis = {
    set: async (key: string, value: string) => keys.set(key, value),
  } as unknown as RedisClient;
  const config = {
    get: (name: string) => ENV[name],
    getOrThrow: (name: string) => ENV[name],
  } as unknown as ConfigService;
  const fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(JSON.stringify(reply.body), { status: reply.status }),
    );
  return { keys, fetchMock, store: new DayPackageStore(redis, config) };
}

const dayPackage = (eventId: number, day: number) => ({
  event_id: eventId,
  event_name: 'Giải Cúp CLB Jujitsu 2026',
  day,
  slots: [{ name: 'Sàn 1', start_time: '08:00', matches: [] }],
});

describe('DayPackageStore khi có EVENT_DAY (venue trên VPS)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('kéo gói đúng giải, đúng ngày từ writer kèm khóa sân rồi ghi vào Redis', async () => {
    const { keys, fetchMock, store } = setup({
      status: 200,
      body: dayPackage(14, 1),
    });
    await store.onModuleInit();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'http://scoring:3005/api/scoring/venue/day-package?eventId=14&day=1',
    );
    expect(init?.headers).toEqual({ 'x-venue-key': ENV.VENUE_API_KEY });
    expect(JSON.parse(keys.get(DAY_PACKAGE_KEY) ?? 'null')).toEqual(
      dayPackage(14, 1),
    );
  });

  it('writer từ chối → lỗi nêu HTTP và code, không ghi Redis', async () => {
    const { keys, store } = setup({
      status: 404,
      body: { code: 'DAY_NOT_PUBLISHED' },
    });
    await expect(store.onModuleInit()).rejects.toThrow(
      'HTTP 404 khi kéo gói ngày giải 14 ngày 1 (code=DAY_NOT_PUBLISHED)',
    );
    expect(keys.size).toBe(0);
  });

  it('writer trả gói ngày khác → lỗi, không ghi Redis', async () => {
    const { keys, store } = setup({ status: 200, body: dayPackage(14, 2) });
    await expect(store.onModuleInit()).rejects.toThrow(
      'khác EVENT_ID=14 EVENT_DAY=1',
    );
    expect(keys.size).toBe(0);
  });

  it('writer trả JSON thiếu slots → lỗi, không ghi Redis', async () => {
    const { keys, store } = setup({
      status: 200,
      body: { event_id: 14, day: 1 },
    });
    await expect(store.onModuleInit()).rejects.toThrow(
      'Gói ngày từ writer thiếu event_id, day hoặc slots',
    );
    expect(keys.size).toBe(0);
  });
});
