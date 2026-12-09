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
import { JudgesService } from './judges.service';
import { MatchesService } from './matches.service';
import { ScoresService } from './scores.service';
import { TimersService } from './timers.service';
import type { IRoundTimer } from './types/matches.types';

// Redis giả trong RAM, chỉ các lệnh feature matches dùng; multi() ghi khi exec().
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
      const existed = strings.has(key) || hashes.has(key) || lists.has(key);
      strings.delete(key);
      hashes.delete(key);
      lists.delete(key);
      return existed ? 1 : 0;
    },
    expire: () => 1,
    hSetNX: (key: string, field: string, value: string) => {
      if (hashes.get(key)?.[field] !== undefined) return 0;
      hashes.set(key, { ...hashes.get(key), [field]: value });
      return 1;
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
    hGetAll: async (key: string) => ({ ...hashes.get(key) }),
    del: async (key: string) => write.del(key),
    expire: async () => 1,
    async *scanIterator({ MATCH }: { MATCH: string }) {
      const pattern = new RegExp(`^${MATCH.replace(/\*/g, '.*')}$`);
      yield [...hashes.keys()].filter((key) => pattern.test(key));
    },
    lLen: async (key: string) => listOf(key).length,
    lRange: async (key: string, start: number, stop: number) =>
      listOf(key).slice(start, stop === -1 ? undefined : stop + 1),
    multi() {
      const ops: Array<() => unknown> = [];
      const tx = Object.fromEntries(
        Object.entries(write).map(([name, op]) => [
          name,
          (...args: never[]) => {
            ops.push(() => (op as (...a: never[]) => unknown)(...args));
            return tx;
          },
        ]),
      ) as Record<string, (...args: unknown[]) => unknown> & {
        exec: () => Promise<unknown[]>;
      };
      tx.exec = async () => ops.map((op) => op());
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
  const client = redis as unknown as RedisClient;
  const service = new MatchesService(client, store);
  const timers = new TimersService(client, service);
  const judges = new JudgesService(client, service, store);
  const scores = new ScoresService(client, service);
  return { redis, service, timers, judges, scores };
}

const timerOf = (redis: { strings: Map<string, string> }) =>
  JSON.parse(redis.strings.get(roundTimerKey(21, 1)) ?? 'null') as IRoundTimer;

describe('MatchesService.open', () => {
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

describe('TimersService (đồng hồ hiệp)', () => {
  const target = { matchId: 21, round: 1 };
  afterEach(() => jest.useRealTimers());

  it('chưa mở trận → NO_MATCH_OPEN', async () => {
    const { timers } = setup();
    expect(await timers.command(target, { type: 'timer_start' })).toEqual({
      ok: false,
      code: 'NO_MATCH_OPEN',
    });
  });

  it('nút nhắm hiệp hoặc trận khác đồng hồ hiện hành → STALE_COMMAND, không ghi', async () => {
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    expect(
      await timers.command({ matchId: 21, round: 2 }, { type: 'timer_start' }),
    ).toEqual({ ok: false, code: 'STALE_COMMAND' });
    expect(timerOf(redis).status).toBe('IDLE');
  });

  it('bắt đầu rồi tới mốc: hẹn giờ tự chốt hết giờ, ghi nhật ký, báo tab', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const { redis, service, timers } = setup();
    const changed = jest.fn();
    service.onChange(changed);
    await service.open(21, 'open-a');
    expect(await timers.command(target, { type: 'timer_start' })).toEqual({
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
    timers.onModuleDestroy();
  });

  it('venue khởi động lại khi đồng hồ đang chạy: quá hạn thì chốt hết giờ ngay, chưa thì chạy tiếp tới mốc', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const before = setup();
    await before.service.open(21, 'open-a');
    await before.timers.command(target, { type: 'timer_start' });
    before.timers.onModuleDestroy();

    // Khởi động lại sau 60 giây: còn 120 giây, đồng hồ vẫn chạy.
    jest.setSystemTime(1_060_000);
    const after = setup(before.redis);
    await after.timers.onApplicationBootstrap();
    expect(timerOf(after.redis).status).toBe('RUNNING');
    await jest.advanceTimersByTimeAsync(119_000);
    expect(timerOf(after.redis).status).toBe('RUNNING');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(timerOf(after.redis).status).toBe('STOPPED');
    after.timers.onModuleDestroy();
  });

  it('Redis mất kết nối đúng lúc hết giờ: thử lại tới khi ghi được, chốt hết giờ đúng một lần', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(target, { type: 'timer_start' });
    redis.status.down = true;
    await jest.advanceTimersByTimeAsync(183_000);
    expect(timerOf(redis).status).toBe('RUNNING');

    redis.status.down = false;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(timerOf(redis).status).toBe('STOPPED');
    const { state } = await service.stateEvent();
    const timeUps = state?.logs.filter((line) => line[3] === 'Hết giờ hiệp 1');
    expect(timeUps).toHaveLength(1);
    timers.onModuleDestroy();
  });
});

describe('JudgesService + ScoresService (ghép ghế, phiếu điểm)', () => {
  // Bàn tạo PIN, máy gửi PIN + ghế, bàn duyệt; trả judgeId của ghế.
  async function seat(
    judges: JudgesService,
    position: number,
  ): Promise<string> {
    const { pin, judgeId } = await judges.createPin();
    const submitted = await judges.submitPin(
      `socket-${position}`,
      pin,
      position,
    );
    if (!('pendingToken' in submitted)) throw new Error('PIN bị từ chối');
    const approved = await judges.approve(submitted.pendingToken);
    if (!approved.ok) throw new Error('duyệt thất bại');
    return judgeId;
  }

  it('PIN dùng một lần: duyệt xong ghế J2 có người, gửi lại PIN cũ bị từ chối', async () => {
    const { service, judges } = setup();
    await service.open(21, 'open-a');
    const { pin } = await judges.createPin();
    const submitted = await judges.submitPin('socket-a', pin, 2);
    expect(submitted.ok).toBe(true);
    expect((await service.stateEvent()).state?.pending).toHaveLength(1);
    expect(await judges.submitPin('socket-b', pin, 3)).toEqual({
      ok: false,
      code: 'PIN_INVALID',
    });
    if (!('pendingToken' in submitted)) throw new Error('thiếu pendingToken');
    await judges.approve(submitted.pendingToken);

    // Máy thứ hai xin ghế J2 đang có người: từ chối duyệt, yêu cầu vẫn chờ (bàn gỡ người cũ rồi duyệt lại).
    const second = await judges.createPin();
    const asked = await judges.submitPin('socket-c', second.pin, 2);
    if (!('pendingToken' in asked)) throw new Error('thiếu pendingToken');
    expect(await judges.approve(asked.pendingToken)).toEqual({
      ok: false,
      code: 'SEAT_TAKEN',
    });
    await judges.reject(asked.pendingToken);
    const { state } = await service.stateEvent();
    expect(state?.pending).toEqual([]);
    expect(state?.judges[1]).toMatchObject({
      pos: 'J2',
      name: 'Giám định J2',
    });
    expect(state?.rounds[1].J2?.state).toBe('scoring');
  });

  it('J2 chấm chỉ vào phiếu của J2; máy không còn ngồi ghế hay hiệp cũ bị từ chối', async () => {
    const { service, judges, scores } = setup();
    await service.open(21, 'open-a');
    const j1 = await seat(judges, 1);
    const j2 = await seat(judges, 2);
    expect(
      await scores.scoreUpdate(j2, {
        round: 1,
        field: 'red_takedown',
        value: 2,
      }),
    ).toEqual({ ok: true });
    const { state } = await service.stateEvent();
    expect(state?.rounds[1].J2?.red.td).toBe(2);
    expect(state?.rounds[1].J1?.red.td).toBe(0);

    expect(
      await scores.scoreUpdate(j2, {
        round: 2,
        field: 'red_takedown',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'ROUND_STALE' });
    await judges.remove(1);
    expect(
      await scores.scoreUpdate(j1, {
        round: 1,
        field: 'red_takedown',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'JUDGE_NOT_SEATED' });
  });

  it('gửi phiếu → bàn thấy "Chờ duyệt", không sửa được nữa; mở lại thì sửa tiếp', async () => {
    const { service, judges, scores } = setup();
    await service.open(21, 'open-a');
    const j2 = await seat(judges, 2);
    expect(await scores.submit(j2, 1)).toEqual({ ok: true });
    const { state } = await service.stateEvent();
    expect(state?.rounds[1].J2?.state).toBe('sent');
    expect(state?.logs[0].slice(1)).toEqual(['J2', 'J2', 'J2 gửi điểm hiệp 1']);
    expect(
      await scores.scoreUpdate(j2, {
        round: 1,
        field: 'red_striking',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'SHEET_SUBMITTED' });
    expect(await scores.reopen(j2, 1)).toEqual({ ok: true });
    expect(
      await scores.scoreUpdate(j2, {
        round: 1,
        field: 'red_striking',
        value: 1,
      }),
    ).toEqual({ ok: true });
  });
});
