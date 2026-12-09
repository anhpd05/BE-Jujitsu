import type { RedisClient } from '@org/configuration/redis.module';
import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import {
  OUTBOX_KEY,
  roundTimerKey,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import type { DayPackageStore } from '../day-package/day-package.store';
import type { IRoundTimer } from './live-state';
import { LiveService } from './live.service';

// Redis giả trong RAM, chỉ các lệnh LiveService dùng; multi() ghi khi exec().
function fakeRedis() {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Record<string, string>>();
  const lists = new Map<string, string[]>();
  const listOf = (key: string) => lists.get(key) ?? [];
  const write = {
    set: (key: string, value: string) => strings.set(key, value),
    hSet: (key: string, value: Record<string, string>) =>
      hashes.set(key, { ...hashes.get(key), ...value }),
    del: (key: string) => {
      strings.delete(key);
      hashes.delete(key);
      lists.delete(key);
    },
    lPush: (key: string, value: string) =>
      lists.set(key, [value, ...listOf(key)]),
    rPush: (key: string, value: string) =>
      lists.set(key, [...listOf(key), value]),
    lTrim: (key: string, start: number, stop: number) =>
      lists.set(key, listOf(key).slice(start, stop + 1)),
  };
  // down = true: mọi lệnh đọc ném lỗi, giả Redis mất kết nối.
  const status = { down: false };
  return {
    status,
    strings,
    lists,
    get: async (key: string) => {
      if (status.down) throw new Error('Redis mất kết nối');
      return strings.get(key) ?? null;
    },
    hGetAll: async (key: string) => hashes.get(key) ?? {},
    lLen: async (key: string) => listOf(key).length,
    lRange: async (key: string, start: number, stop: number) =>
      listOf(key).slice(start, stop === -1 ? undefined : stop + 1),
    multi() {
      const ops: Array<() => void> = [];
      const tx = Object.fromEntries(
        Object.entries(write).map(([name, op]) => [
          name,
          (...args: never[]) => {
            ops.push(() => (op as (...a: never[]) => unknown)(...args));
            return tx;
          },
        ]),
      ) as Record<string, (...args: unknown[]) => unknown> & {
        exec: () => Promise<void>;
      };
      tx.exec = async () => ops.forEach((op) => op());
      return tx;
    },
  };
}

function buildMatch(id: number): IDayPackageMatch {
  return {
    id,
    bout: id,
    category_name: 'Nam -69kg',
    round_label: 'Vòng 3',
    status: 'SCHEDULED',
    round_count: 2,
    round_seconds: 180,
    red: { name: `Đỏ ${id}`, club: 'CLB A', known: true },
    blue: { name: `Xanh ${id}`, club: 'CLB B', known: true },
  };
}

const dayPackage = {
  event_id: 10,
  day: 2,
  slots: [{ id: 1, matches: [buildMatch(21), buildMatch(24)] }],
} as unknown as IDayPackage;

function setup(redis = fakeRedis()) {
  const store = {
    get: async () => dayPackage,
    currentMatchId: async () => {
      const stored = redis.strings.get(SLOT_MATCH_KEY);
      return stored === undefined ? null : Number(stored);
    },
  } as unknown as DayPackageStore;
  const service = new LiveService(redis as unknown as RedisClient, store);
  return { redis, service };
}

const timerOf = (redis: { strings: Map<string, string> }) =>
  JSON.parse(redis.strings.get(roundTimerKey(21, 1)) ?? 'null') as IRoundTimer;

describe('LiveService.open', () => {
  it('mở trận: ghi các khóa trận, con trỏ sàn và đúng một lệnh open', async () => {
    const { redis, service } = setup();
    const view = await service.open(21, 'open-a');
    expect(view).toMatchObject({ matchId: '21', status: 'IDLE', rem: 180 });
    expect(redis.strings.get(SLOT_MATCH_KEY)).toBe('21');
    expect(await service.outboxItems()).toEqual([
      expect.objectContaining({
        kind: 'open',
        matchId: 21,
        body: expect.objectContaining({ openId: 'open-a' }),
      }),
    ]);
    expect((await service.stateEvent()).state).toEqual(view);
  });

  it('bấm lại đúng trận đang mở (kể cả openId khác, gửi song song): trả trạng thái cũ, không thêm lệnh', async () => {
    const { redis, service } = setup();
    const [first, second] = await Promise.all([
      service.open(21, 'open-a'),
      service.open(21, 'open-b'),
    ]);
    expect(second).toEqual(first);
    expect(redis.lists.get(OUTBOX_KEY)).toHaveLength(1);
  });

  it('đang chấm trận khác → 409 ANOTHER_MATCH_OPEN', async () => {
    const { service } = setup();
    await service.open(21, 'open-a');
    await expect(service.open(24, 'open-b')).rejects.toThrow(
      'ANOTHER_MATCH_OPEN',
    );
  });

  it('trận không có trong gói → 404 MATCH_NOT_IN_DAY_PACKAGE', async () => {
    const { service } = setup();
    await expect(service.open(99, 'open-a')).rejects.toThrow(
      'MATCH_NOT_IN_DAY_PACKAGE',
    );
  });
});

describe('LiveService đồng hồ', () => {
  const target = { matchId: 21, round: 1 };
  afterEach(() => jest.useRealTimers());

  it('chưa mở trận → NO_MATCH_OPEN', async () => {
    const { service } = setup();
    expect(await service.command(target, { type: 'timer_start' })).toEqual({
      ok: false,
      code: 'NO_MATCH_OPEN',
    });
  });

  it('nút nhắm hiệp hoặc trận khác đồng hồ hiện hành → STALE_COMMAND, không ghi', async () => {
    const { redis, service } = setup();
    await service.open(21, 'open-a');
    expect(
      await service.command({ matchId: 21, round: 2 }, { type: 'timer_start' }),
    ).toEqual({ ok: false, code: 'STALE_COMMAND' });
    expect(timerOf(redis).status).toBe('IDLE');
  });

  it('bắt đầu rồi tới mốc: hẹn giờ tự chốt hết giờ, ghi nhật ký, báo tab', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const { redis, service } = setup();
    const changed = jest.fn();
    service.onChange(changed);
    await service.open(21, 'open-a');
    expect(await service.command(target, { type: 'timer_start' })).toEqual({
      ok: true,
    });
    expect(timerOf(redis).status).toBe('RUNNING');

    await jest.advanceTimersByTimeAsync(180_000);
    expect(timerOf(redis)).toMatchObject({
      status: 'STOPPED',
      mainTimer: { lastStartedAt: null, accumulated: 180 },
    });
    const { state } = await service.stateEvent();
    expect(state?.logs[0][3]).toBe('Hết giờ hiệp 1');
    // open, start, hết giờ
    expect(changed).toHaveBeenCalledTimes(3);
    service.onModuleDestroy();
  });

  it('venue khởi động lại khi đồng hồ đang chạy: quá hạn thì chốt hết giờ ngay, chưa thì chạy tiếp tới mốc', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const before = setup();
    await before.service.open(21, 'open-a');
    await before.service.command(target, { type: 'timer_start' });
    before.service.onModuleDestroy();

    // Khởi động lại sau 60 giây: còn 120 giây, đồng hồ vẫn chạy.
    jest.setSystemTime(1_060_000);
    const after = setup(before.redis);
    await after.service.onApplicationBootstrap();
    expect(timerOf(after.redis).status).toBe('RUNNING');
    await jest.advanceTimersByTimeAsync(119_000);
    expect(timerOf(after.redis).status).toBe('RUNNING');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(timerOf(after.redis).status).toBe('STOPPED');
    after.service.onModuleDestroy();
  });

  it('Redis mất kết nối đúng lúc hết giờ: thử lại tới khi ghi được, chốt hết giờ đúng một lần', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const { redis, service } = setup();
    await service.open(21, 'open-a');
    await service.command(target, { type: 'timer_start' });
    redis.status.down = true;
    await jest.advanceTimersByTimeAsync(183_000);
    expect(timerOf(redis).status).toBe('RUNNING');

    redis.status.down = false;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(timerOf(redis).status).toBe('STOPPED');
    const { state } = await service.stateEvent();
    const timeUps = state?.logs.filter((line) => line[3] === 'Hết giờ hiệp 1');
    expect(timeUps).toHaveLength(1);
    service.onModuleDestroy();
  });
});
