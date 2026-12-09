import type { RedisClient } from '@org/configuration/redis.module';
import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import { CURRENT_MATCH_KEY, OUTBOX_KEY } from '../../common/constants';
import type { DayPackageStore } from '../day-package/day-package.store';
import { LiveService } from './live.service';

// Redis giả trong RAM, chỉ các lệnh LiveService dùng; multi() ghi khi exec().
function fakeRedis() {
  const strings = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const redis = {
    strings,
    lists,
    get: async (key: string) => strings.get(key) ?? null,
    lLen: async (key: string) => lists.get(key)?.length ?? 0,
    lRange: async (key: string) => lists.get(key) ?? [],
    multi() {
      const ops: Array<() => void> = [];
      const tx = {
        set: (key: string, value: string) => (
          ops.push(() => strings.set(key, value)),
          tx
        ),
        rPush: (key: string, value: string) => (
          ops.push(() => lists.set(key, [...(lists.get(key) ?? []), value])),
          tx
        ),
        exec: async () => ops.forEach((op) => op()),
      };
      return tx;
    },
  };
  return redis;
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

function setup() {
  const redis = fakeRedis();
  const store = {
    get: async () => dayPackage,
    currentMatchId: async () => {
      const stored = redis.strings.get(CURRENT_MATCH_KEY);
      return stored === undefined ? null : Number(stored);
    },
  } as unknown as DayPackageStore;
  const service = new LiveService(redis as unknown as RedisClient, store);
  return { redis, service };
}

describe('LiveService.open', () => {
  it('mở trận: ghi snapshot, con trỏ và đúng một lệnh open', async () => {
    const { redis, service } = setup();
    const state = await service.open(21, 'open-a');
    expect(state.matchId).toBe('21');
    expect(redis.strings.get(CURRENT_MATCH_KEY)).toBe('21');
    expect(await service.outboxItems()).toEqual([
      expect.objectContaining({
        kind: 'open',
        matchId: 21,
        body: expect.objectContaining({ openId: 'open-a' }),
      }),
    ]);
    expect((await service.stateEvent()).state).toEqual(state);
  });

  it('bấm lại đúng trận đang mở (kể cả openId khác, gửi song song): trả snapshot cũ, không thêm lệnh', async () => {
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
