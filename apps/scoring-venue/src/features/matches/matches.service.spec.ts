import type { RedisClient } from '@org/configuration/redis.module';
import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import {
  ENDED_MATCHES_KEY,
  judgeScoreKey,
  judgeSessionKey,
  matchMedicalKey,
  OUTBOX_KEY,
  roundTimerKey,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import { markEnded } from '../day-package/day-package.mapper';
import type { DayPackageStore } from '../day-package/day-package.store';
import { JudgesService } from './judges.service';
import {
  MatchesService,
  matchVerdict,
  parseMatchResult,
} from './matches.service';
import { ScoresService } from './scores.service';
import { TimersService } from './timers.service';
import type {
  IRoundTimer,
  IScoreLiveRound,
  OutboxItem,
} from './types/matches.types';

// Redis giả trong RAM, chỉ các lệnh feature matches dùng; multi() ghi khi exec().
function fakeRedis() {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Record<string, string>>();
  const lists = new Map<string, string[]>();
  const sets = new Map<string, Set<string>>();
  const listOf = (key: string) => lists.get(key) ?? [];
  const write = {
    set: (key: string, value: string, options?: { NX?: boolean }) => {
      if (options?.NX && strings.has(key)) return null;
      strings.set(key, value);
      return 'OK';
    },
    hSet: (
      key: string,
      fieldOrValues: string | Record<string, string>,
      value?: string,
    ) =>
      hashes.set(key, {
        ...hashes.get(key),
        ...(typeof fieldOrValues === 'string'
          ? { [fieldOrValues]: value ?? '' }
          : fieldOrValues),
      }),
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
    sAdd: (key: string, member: string) =>
      sets.set(key, new Set([...(sets.get(key) ?? []), member])),
  };
  // down = true: mọi lệnh đọc ném lỗi, giả Redis mất kết nối.
  const status = { down: false };
  return {
    status,
    strings,
    lists,
    sets,
    get: async (key: string) => {
      if (status.down) throw new Error('Redis mất kết nối');
      return strings.get(key) ?? null;
    },
    hGetAll: async (key: string) => ({ ...hashes.get(key) }),
    hSet: async (
      key: string,
      fieldOrValues: string | Record<string, string>,
      value?: string,
    ) => write.hSet(key, fieldOrValues, value),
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
    // Như DayPackageStore.get: trận đã ghi kết quả trên laptop mang status FINISHED.
    get: async () =>
      markEnded(
        dayPackage,
        new Set([...(redis.sets.get(ENDED_MATCHES_KEY) ?? [])].map(Number)),
      ),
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

const timerOf = (redis: { strings: Map<string, string> }, round = 1) =>
  JSON.parse(
    redis.strings.get(roundTimerKey(21, round)) ?? 'null',
  ) as IRoundTimer;

// Lệnh cuối trong outbox.
const lastCommand = async (service: MatchesService) =>
  (await service.outboxItems()).at(-1) as OutboxItem;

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

  it('bắt đầu rồi tới mốc: hẹn giờ tự chốt hết giờ, đồng hồ sang hiệp 2 (bảng điểm vẫn hiệp 1), báo tab', async () => {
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
    expect(state?.logs.slice(0, 2).map((line) => line[3])).toEqual([
      'Đồng hồ sang hiệp 2, nghỉ giữa hiệp tự chạy sau 5 giây',
      'Hết giờ hiệp 1',
    ]);
    expect(state).toMatchObject({
      round: 1,
      timerRound: 2,
      status: 'IDLE',
      rem: 180,
    });
    // Nút đồng hồ giờ nhắm hiệp 2; lệnh còn nhắm hiệp 1 bị từ chối.
    expect(await timers.command(target, { type: 'timer_start' })).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    // open, start, hết giờ
    expect(changed).toHaveBeenCalledTimes(3);
    timers.onModuleDestroy();
  });

  it('hết giờ hiệp chính cuối: đồng hồ đứng STOPPED, không sang hiệp mới', async () => {
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    const toRound2 = await timers.command(target, {
      type: 'timer_adjust',
      seconds: -180,
    });
    expect(toRound2).toEqual({ ok: true });
    // Đang đứng thì kéo về 0 chỉ dừng ở 0; bắt đầu rồi kéo về 0 mới là hết giờ.
    await timers.command(target, { type: 'timer_start' });
    await timers.command(target, { type: 'timer_adjust', seconds: -1 });
    expect((await service.stateEvent()).state?.timerRound).toBe(2);
    const round2 = { matchId: 21, round: 2 };
    await timers.command(round2, { type: 'timer_start' });
    await timers.command(round2, { type: 'timer_adjust', seconds: -180 });
    expect(timerOf(redis, 2).status).toBe('STOPPED');
    expect(redis.strings.has(roundTimerKey(21, 3))).toBe(false);
    expect((await service.stateEvent()).state).toMatchObject({
      timerRound: 2,
      status: 'STOPPED',
    });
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
        matchId: 21,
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
        matchId: 21,
        round: 2,
        field: 'red_takedown',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'ROUND_STALE' });
    await judges.remove(1);
    expect(
      await scores.scoreUpdate(j1, {
        matchId: 21,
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
    expect(await scores.submit(j2, { matchId: 21, round: 1 })).toEqual({
      ok: true,
    });
    const { state } = await service.stateEvent();
    expect(state?.rounds[1].J2?.state).toBe('sent');
    expect(state?.logs[0].slice(1)).toEqual(['J2', 'J2', 'J2 gửi điểm hiệp 1']);
    expect(
      await scores.scoreUpdate(j2, {
        matchId: 21,
        round: 1,
        field: 'red_striking',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'SHEET_SUBMITTED' });
    expect(await scores.reopen(j2, { matchId: 21, round: 1 })).toEqual({
      ok: true,
    });
    expect(
      await scores.scoreUpdate(j2, {
        matchId: 21,
        round: 1,
        field: 'red_striking',
        value: 1,
      }),
    ).toEqual({ ok: true });
  });
});

describe('Duyệt hiệp, sửa điểm, màn chiếu, hiệp phụ, đặt lại, kết quả', () => {
  async function seated() {
    const ctx = setup();
    await ctx.service.open(21, 'open-a');
    const seatAt = async (position: number) => {
      const { pin, judgeId } = await ctx.judges.createPin();
      const submitted = await ctx.judges.submitPin(
        `s-${position}`,
        pin,
        position,
      );
      if (!('pendingToken' in submitted)) throw new Error('PIN bị từ chối');
      await ctx.judges.approve(submitted.pendingToken);
      return judgeId;
    };
    return { ...ctx, j1: await seatAt(1), j2: await seatAt(2) };
  }

  // Ghế chấm một trường rồi gửi phiếu hiệp `round`.
  async function score(
    scores: ScoresService,
    judgeId: string,
    round: number,
    field: string,
    value: number,
  ) {
    await scores.scoreUpdate(judgeId, { matchId: 21, round, field, value });
    await scores.submit(judgeId, { matchId: 21, round: round });
  }

  it('duyệt hiệp 1: ghế đã gửi được duyệt, ghế chưa gửi bị bỏ qua, bảng điểm sang hiệp 2, xếp lệnh round', async () => {
    const { service, scores, j1, j2 } = await seated();
    await score(scores, j1, 1, 'red_takedown', 3);
    expect(await scores.approve(21, 1)).toEqual({ ok: true, skipped: [j2] });

    const { state } = await service.stateEvent();
    expect(state?.round).toBe(2);
    expect(state?.rounds[1]).toMatchObject({
      display: false,
      J1: { state: 'approved', red: { td: 3 }, win: { red: 10, blue: 9 } },
      J2: { state: 'skipped' },
    });
    expect(state?.logs[0][3]).toBe('Duyệt điểm hiệp 1: J1 · bỏ qua J2');
    expect(await lastCommand(service)).toMatchObject({
      kind: 'round',
      matchId: 21,
      round: 1,
      body: {
        openId: 'open-a',
        judges: [
          { seat: 'J1', skipped: false, red: { takedown: 3, winning: 10 } },
          { seat: 'J2', skipped: true },
        ],
      },
    });

    // Duyệt lại hiệp 1, duyệt trước hiệp 3, ghế bị bỏ qua gửi phiếu hiệp 1: đều bị từ chối.
    expect(await scores.approve(21, 1)).toEqual({
      ok: false,
      code: 'ROUND_APPROVED',
    });
    expect(await scores.approve(21, 3)).toEqual({
      ok: false,
      code: 'ROUND_NOT_CURRENT',
    });
    // Nút bấm từ màn của trận khác (hộp thoại cũ) không ghi vào trận đang chấm.
    expect(await scores.approve(24, 2)).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    expect(await scores.submit(j2, { matchId: 21, round: 1 })).toEqual({
      ok: false,
      code: 'ROUND_STALE',
    });
  });

  it('ghế đã gửi rồi mở lại mà chưa gửi lại: duyệt thì nộp thay bản mới nhất', async () => {
    const { service, scores, j1 } = await seated();
    await score(scores, j1, 1, 'red_takedown', 1);
    await scores.reopen(j1, { matchId: 21, round: 1 });
    await scores.scoreUpdate(j1, {
      matchId: 21,
      round: 1,
      field: 'red_takedown',
      value: 4,
    });
    // Bàn thấy trước phiếu này sẽ được tính khi duyệt hiệp.
    const before = (await service.stateEvent()).state?.rounds[1].J1;
    expect(before).toMatchObject({ state: 'scoring', resubmit: true });
    await scores.approve(21, 1);
    const { state } = await service.stateEvent();
    expect(state?.rounds[1].J1).toMatchObject({
      state: 'approved',
      red: { td: 4 },
    });
  });

  it('hiệp chính cuối đã duyệt: bảng điểm đứng ở hiệp cuối, ghế bị bỏ qua không ghi thêm được', async () => {
    const { service, scores, j1, j2 } = await seated();
    await scores.approve(21, 1);
    await score(scores, j1, 2, 'red_striking', 2);
    await scores.approve(21, 2);
    expect((await service.stateEvent()).state?.round).toBe(2);
    expect(
      await scores.scoreUpdate(j2, {
        matchId: 21,
        round: 2,
        field: 'red_striking',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'SHEET_APPROVED' });
    expect(await scores.approve(21, 2)).toEqual({
      ok: false,
      code: 'ROUND_APPROVED',
    });
  });

  it('chưa ghế nào → NO_JUDGES', async () => {
    const { service, scores } = setup();
    await service.open(21, 'open-a');
    expect(await scores.approve(21, 1)).toEqual({
      ok: false,
      code: 'NO_JUDGES',
    });
  });

  it('sửa điểm thắng ghế đã duyệt: màn hình, phiếu, lệnh round gửi lại đều theo điểm mới', async () => {
    const { redis, service, scores, j1 } = await seated();
    await score(scores, j1, 1, 'red_takedown', 3);
    await scores.approve(21, 1);
    expect(await scores.edit(21, { round: 1, position: 1, red: 8 })).toEqual({
      ok: true,
    });
    const { state } = await service.stateEvent();
    expect(state?.rounds[1].J1?.win).toEqual({ red: 8, blue: 9 });
    expect(state?.logs[0][3]).toBe('Sửa điểm J1 hiệp 1: 10-9 → 8-9');
    expect(
      (await redis.hGetAll(judgeScoreKey(21, 1, j1))).red_winning_score,
    ).toBe('8');
    expect(await lastCommand(service)).toMatchObject({
      kind: 'round',
      round: 1,
      body: { judges: [{ seat: 'J1', red: { winning: 8 } }, { seat: 'J2' }] },
    });
    expect(await scores.edit(21, { round: 1, position: 2, red: 8 })).toEqual({
      ok: false,
      code: 'SEAT_NOT_APPROVED',
    });
    expect(await scores.edit(21, { round: 2, position: 1, red: 8 })).toEqual({
      ok: false,
      code: 'ROUND_NOT_APPROVED',
    });
  });

  it('bật màn chiếu chỉ cho hiệp đã duyệt', async () => {
    const { service, scores } = await seated();
    await scores.approve(21, 1);
    expect(await scores.confirm(21, 1, true)).toEqual({ ok: true });
    expect((await service.stateEvent()).state?.rounds[1].display).toBe(true);
    expect(await scores.confirm(21, 2, true)).toEqual({
      ok: false,
      code: 'ROUND_NOT_APPROVED',
    });
  });

  it('hiệp phụ: cần duyệt hiệp chính cuối; chưa hòa thì hỏi lại; force thì tạo, chỉ một lần', async () => {
    const { redis, service, scores, timers, j1 } = await seated();
    await score(scores, j1, 1, 'red_takedown', 3);
    await scores.approve(21, 1);
    expect(await service.startOt(21, false)).toEqual({
      ok: false,
      code: 'ROUNDS_NOT_APPROVED',
    });
    await scores.approve(21, 2);
    // J1 nghiêng đỏ, J2 bị bỏ qua cả hai hiệp: 1/1 phiếu là đa số → đỏ thắng, chưa hòa.
    expect(await service.startOt(21, false)).toEqual({
      ok: false,
      code: 'OT_CONFIRM_REQUIRED',
      verdict: 'RED',
      redVotes: 1,
      blueVotes: 0,
      drawVotes: 0,
    });
    // Hiệp trước còn ném ngã và nghỉ đang chạy: sang hiệp phụ thì dọn.
    await timers.command({ matchId: 21, round: 1 }, { type: 'takedown_start' });
    await timers.command({ matchId: 21, round: 1 }, { type: 'break_start' });
    expect(timerOf(redis).takedown.isRunning).toBe(true);
    expect(await service.startOt(21, true)).toEqual({ ok: true });
    expect(timerOf(redis)).toMatchObject({
      takedown: { isRunning: false, accumulated: 0 },
      breakTimer: { isRunning: false, visible: false },
    });
    const { state } = await service.stateEvent();
    expect(state).toMatchObject({
      round: 3,
      timerRound: 3,
      ot: true,
      otUsed: true,
      base: 60,
      status: 'IDLE',
    });
    expect(Object.keys(state?.rounds ?? {})).toEqual(['1', '2', 'OT']);
    expect(await service.startOt(21, true)).toEqual({
      ok: false,
      code: 'OT_ALREADY_USED',
    });
    timers.onModuleDestroy();
  });

  it('đặt lại toàn trận: về hiệp 1 đủ giờ, xoá phiếu; đã duyệt hiệp nào thì từ chối', async () => {
    const { redis, service, scores, timers, j1 } = await seated();
    await scores.scoreUpdate(j1, {
      matchId: 21,
      round: 1,
      field: 'red_takedown',
      value: 2,
    });
    await timers.command(
      { matchId: 21, round: 1 },
      { type: 'timer_adjust', seconds: -30 },
    );
    await timers.medicalCommand(21, { type: 'medical_start', corner: 'red' });
    expect(await service.resetAll(21)).toEqual({ ok: true });
    // Quỹ y tế về đầy, dựng đủ 3 khối (đỏ, xanh, cả hai), không khối nào chạy.
    expect(
      JSON.parse(redis.strings.get(matchMedicalKey(21)) ?? 'null'),
    ).toEqual({
      medicalRed: {
        durationSeconds: 180,
        lastStartedAt: null,
        accumulated: 0,
        isRunning: false,
      },
      medicalBlue: {
        durationSeconds: 180,
        lastStartedAt: null,
        accumulated: 0,
        isRunning: false,
      },
      medicalBoth: {
        durationSeconds: 180,
        lastStartedAt: null,
        isRunning: false,
      },
    });
    expect(timerOf(redis)).toMatchObject({
      status: 'IDLE',
      mainTimer: { durationSeconds: 180, accumulated: 0 },
    });
    expect(await redis.hGetAll(judgeScoreKey(21, 1, j1))).toEqual({});
    expect((await service.stateEvent()).state?.logs[0][3]).toBe(
      'Đặt lại toàn trận',
    );

    await scores.approve(21, 1);
    expect(await service.resetAll(21)).toEqual({
      ok: false,
      code: 'ROUNDS_APPROVED',
    });
  });

  it('kết quả trận: ENDED, dừng đồng hồ, xếp lệnh finish; sau đó mọi lệnh chấm bị từ chối, bàn mở được trận khác', async () => {
    const { redis, service, scores, timers, j1 } = await seated();
    await timers.command({ matchId: 21, round: 1 }, { type: 'timer_start' });
    const result = parseMatchResult({
      win_corner: 'RED',
      result_type: 'KO',
      finish_round: 1,
      finish_time: '1:45',
      win_method_desc: '',
    });
    if (!result) throw new Error('payload hợp lệ bị từ chối');
    expect(await service.updateResult(21, result)).toEqual({ ok: true });

    const { state } = await service.stateEvent();
    expect(state).toMatchObject({ ended: true, result, status: 'PAUSED' });
    expect(timerOf(redis).mainTimer.lastStartedAt).toBeNull();
    expect(await lastCommand(service)).toEqual({
      kind: 'finish',
      matchId: 21,
      body: {
        openId: 'open-a',
        winCorner: 'RED',
        resultType: 'KO',
        finishRound: 1,
        finishTime: '1:45',
        description: null,
        match: expect.objectContaining({ eventId: 10, bout: 21 }),
      },
    });
    expect(
      await timers.command({ matchId: 21, round: 1 }, { type: 'timer_start' }),
    ).toEqual({ ok: false, code: 'MATCH_ENDED' });
    expect(
      await scores.scoreUpdate(j1, {
        matchId: 21,
        round: 1,
        field: 'red_takedown',
        value: 1,
      }),
    ).toEqual({ ok: false, code: 'MATCH_ENDED' });
    expect(await service.updateResult(21, result)).toEqual({
      ok: false,
      code: 'MATCH_ENDED',
    });
    // Trận đã có kết quả không mở lại được (gói ngày vẫn ghi SCHEDULED); trận kế của sàn mở được.
    await expect(service.open(24, 'open-b')).resolves.toMatchObject({
      matchId: '24',
      ended: false,
    });
    expect(await service.updateResult(24, result)).toEqual({ ok: true });
    await expect(service.open(21, 'open-c')).rejects.toThrow(
      'MATCH_NOT_OPENABLE',
    );
    timers.onModuleDestroy();
  });
});

describe('parseMatchResult', () => {
  it('win_corner bắt buộc; trường khác thiếu thì null; sai giới hạn FinishMatchDto thì từ chối', () => {
    expect(parseMatchResult({ win_corner: 'BLUE' })).toEqual({
      win_corner: 'BLUE',
      result_type: null,
      finish_round: null,
      finish_time: null,
      win_method_desc: null,
    });
    expect(parseMatchResult({ win_corner: 'GREEN' })).toBeNull();
    expect(
      parseMatchResult({ win_corner: 'RED', result_type: 'POINTS' }),
    ).toBeNull();
    expect(
      parseMatchResult({ win_corner: 'RED', finish_round: 21 }),
    ).toBeNull();
    expect(
      parseMatchResult({ win_corner: 'RED', finish_time: '145' }),
    ).toBeNull();
  });
});

describe('matchVerdict (tallyVerdict của MMA)', () => {
  const round = (
    n: number,
    scores: Record<string, [number, number]>,
  ): IScoreLiveRound => ({
    round: n,
    isPublic: false,
    confirmed: false,
    skipped: {},
    judges: Object.fromEntries(
      Object.entries(scores).map(([judgeId, [red, blue]], i) => [
        judgeId,
        {
          position: i + 1,
          name: '',
          red_winning_score: String(red),
          blue_winning_score: String(blue),
        },
      ]),
    ),
  });

  it('cộng điểm từng giám định qua các hiệp; một góc thắng khi quá nửa số giám định', () => {
    const live = {
      1: round(1, { a: [10, 9], b: [9, 10], c: [10, 10] }),
      2: round(2, { a: [10, 9], b: [9, 10], c: [10, 9] }),
    };
    // a đỏ, b xanh, c đỏ → 2/3 đỏ.
    expect(matchVerdict(live, 2)).toEqual({
      verdict: 'RED',
      redVotes: 2,
      blueVotes: 1,
      drawVotes: 0,
    });
    // Chỉ hiệp 1: a đỏ, b xanh, c hòa → không ai quá nửa → hòa.
    expect(matchVerdict(live, 1).verdict).toBe('DRAW');
  });
});

describe('TimersService (đồng hồ phụ: ném ngã, nghỉ giữa hiệp, y tế)', () => {
  const round1 = { matchId: 21, round: 1 };
  const round2 = { matchId: 21, round: 2 };
  const START = 1_000_000;
  afterEach(() => jest.useRealTimers());

  // Mở trận 21, bắt đầu đồng hồ hiệp 1 và để hết hiệp 1 (180 giây): đồng hồ sang hiệp 2.
  async function endRound1() {
    jest.useFakeTimers({ now: START });
    const ctx = setup();
    await ctx.service.open(21, 'open-a');
    await ctx.timers.command(round1, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(180_000);
    return ctx;
  }

  it('hết hiệp chính chưa cuối: nghỉ giữa hiệp tự chạy ở hiệp kế sau 5 giây, lưu trong Redis; hết 60 giây thì tắt, đồng hồ chính vẫn IDLE', async () => {
    const { redis, service, timers } = await endRound1();
    expect(timerOf(redis, 2).breakTimer).toEqual({
      isRunning: true,
      durationSeconds: 60,
      lastStartedAt: START + 185_000,
      visible: true,
      frozenRemaining: null,
    });
    expect((await service.stateEvent()).state?.brk).toEqual({
      on: true,
      base: 60,
      t0: START + 185_000,
      rem: 60,
      shown: true,
      frozen: null,
    });
    await jest.advanceTimersByTimeAsync(64_999);
    expect(timerOf(redis, 2).breakTimer.isRunning).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(timerOf(redis, 2)).toMatchObject({
      status: 'IDLE',
      breakTimer: { isRunning: false, visible: false, frozenRemaining: null },
    });
    const { state } = await service.stateEvent();
    expect(state?.logs[0][3]).toBe('Hết giờ nghỉ');
    expect(state).toMatchObject({ status: 'IDLE', brk: { shown: false } });
    timers.onModuleDestroy();
  });

  it('hiệp chính cuối hết giờ: không có nghỉ tự chạy', async () => {
    jest.useFakeTimers({ now: START });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(180_000);
    await timers.command(round2, { type: 'timer_pause' });
    await timers.command(round2, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(180_000);
    expect(timerOf(redis, 2).status).toBe('STOPPED');
    expect(redis.strings.has(roundTimerKey(21, 3))).toBe(false);
    expect(timerOf(redis, 2).breakTimer.visible).toBe(false);
    timers.onModuleDestroy();
  });

  it('khởi động lại giữa 5 giây chờ: nghỉ vẫn chạy đúng mốc; khởi động lại sau khi quá hạn thì chốt tắt ngay', async () => {
    const before = await endRound1();
    before.timers.onModuleDestroy();
    jest.setSystemTime(START + 182_000);
    const after = setup(before.redis);
    await after.timers.onApplicationBootstrap();
    expect(timerOf(after.redis, 2).breakTimer).toMatchObject({
      isRunning: true,
      visible: true,
      lastStartedAt: START + 185_000,
    });
    await jest.advanceTimersByTimeAsync(62_999);
    expect(timerOf(after.redis, 2).breakTimer.isRunning).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(timerOf(after.redis, 2).breakTimer.isRunning).toBe(false);
    after.timers.onModuleDestroy();

    const late = await endRound1();
    late.timers.onModuleDestroy();
    jest.setSystemTime(START + 900_000);
    const restarted = setup(late.redis);
    await restarted.timers.onApplicationBootstrap();
    expect(timerOf(restarted.redis, 2).breakTimer).toMatchObject({
      isRunning: false,
      visible: false,
    });
    restarted.timers.onModuleDestroy();
  });

  it('venue tắt khi hiệp 1 đang chạy, mở lại sau cả mốc hết hiệp lẫn hết nghỉ: chốt hết trong lần khởi động, không phát nghỉ đã hết', async () => {
    jest.useFakeTimers({ now: START });
    const before = setup();
    await before.service.open(21, 'open-a');
    await before.timers.command(round1, { type: 'timer_start' });
    before.timers.onModuleDestroy();
    jest.setSystemTime(START + 180_000 + 65_000 + 1_000);
    const after = setup(before.redis);
    await after.timers.onApplicationBootstrap();
    // Chưa cho hẹn giờ nào chạy: trạng thái đã chốt ngay trong lần kiểm khi khởi động.
    expect(timerOf(after.redis, 1).status).toBe('STOPPED');
    expect(timerOf(after.redis, 2)).toMatchObject({
      status: 'IDLE',
      breakTimer: { isRunning: false, visible: false },
    });
    expect((await after.service.stateEvent()).state).toMatchObject({
      timerRound: 2,
      brk: { on: false, shown: false },
    });
    after.timers.onModuleDestroy();
  });

  it('bắt đầu đồng hồ hiệp 2 thì nghỉ tắt và popup ẩn', async () => {
    const { redis, service, timers } = await endRound1();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await timers.command(round2, { type: 'timer_start' })).toEqual({
      ok: true,
    });
    expect(timerOf(redis, 2)).toMatchObject({
      status: 'RUNNING',
      breakTimer: { isRunning: false, visible: false },
    });
    expect((await service.stateEvent()).state?.brk).toMatchObject({
      on: false,
      shown: false,
    });
    timers.onModuleDestroy();
  });

  it('nghỉ bấm tay: khóa khi đồng hồ chính chạy; dừng giữ popup và số đứng; đóng ẩn popup; đổi thời lượng', async () => {
    jest.useFakeTimers({ now: START });
    const { service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    expect(await timers.command(round1, { type: 'break_start' })).toEqual({
      ok: false,
      code: 'CLOCK_RUNNING',
    });
    await timers.command(round1, { type: 'timer_pause' });
    expect(await timers.command(round1, { type: 'break_start' })).toEqual({
      ok: true,
    });
    await jest.advanceTimersByTimeAsync(15_000);
    await timers.command(round1, { type: 'break_stop' });
    let view = (await service.stateEvent()).state;
    expect(view?.brk).toMatchObject({
      on: false,
      t0: null,
      shown: true,
      frozen: 45,
    });
    await timers.command(round1, { type: 'break_adjust', seconds: 10 });
    view = (await service.stateEvent()).state;
    expect(view?.brk).toMatchObject({ base: 70, frozen: 55 });
    await timers.command(round1, { type: 'break_close' });
    expect((await service.stateEvent()).state?.brk.shown).toBe(false);
    // Hiệp khác hiệp hiện hành → STALE_COMMAND như lệnh đồng hồ chính.
    expect(await timers.command(round2, { type: 'break_start' })).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    timers.onModuleDestroy();
  });

  it('takedown chạy song song đồng hồ chính; hết 20 giây tự đặt lại; bắt đầu lại đếm từ 0', async () => {
    jest.useFakeTimers({ now: START });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    expect(await timers.command(round1, { type: 'takedown_start' })).toEqual({
      ok: true,
    });
    expect((await service.stateEvent()).state?.td).toEqual({
      on: true,
      base: 20,
      t0: START,
      rem: 20,
    });
    await jest.advanceTimersByTimeAsync(19_999);
    expect(timerOf(redis).takedown.isRunning).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(timerOf(redis)).toMatchObject({
      status: 'RUNNING',
      takedown: { isRunning: false, accumulated: 0, lastStartedAt: null },
    });
    const { state } = await service.stateEvent();
    expect(state?.logs[0][3]).toBe('Hết 20 giây takedown');
    expect(state?.td).toMatchObject({ on: false, rem: 20, t0: null });

    // Bấm dừng giữa chừng: số giây đã chạy giữ lại (rem còn 13), chạy lại thì về 0.
    await timers.command(round1, { type: 'takedown_start' });
    await jest.advanceTimersByTimeAsync(7_000);
    await timers.command(round1, { type: 'takedown_stop' });
    expect((await service.stateEvent()).state?.td).toMatchObject({
      on: false,
      rem: 13,
    });
    await timers.command(round1, { type: 'takedown_start' });
    expect((await service.stateEvent()).state?.td.rem).toBe(20);
    await timers.command(round1, { type: 'takedown_reset' });
    expect((await service.stateEvent()).state?.td).toMatchObject({
      on: false,
      rem: 20,
    });
    timers.onModuleDestroy();
  });

  it('hết hiệp khi takedown đang chạy: takedown của hiệp đó về 0', async () => {
    jest.useFakeTimers({ now: START });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(170_000);
    await timers.command(round1, { type: 'takedown_start' });
    await jest.advanceTimersByTimeAsync(10_000);
    expect(timerOf(redis, 1)).toMatchObject({
      status: 'STOPPED',
      takedown: { isRunning: false, accumulated: 0 },
    });
    timers.onModuleDestroy();
  });

  it('hiệp đã STOPPED: takedown_start bị từ chối; dừng, đặt lại vẫn nhận mà không dựng lại hiệp kế', async () => {
    jest.useFakeTimers({ now: START });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(180_000);
    await timers.command(round2, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(180_000);
    expect(timerOf(redis, 2).status).toBe('STOPPED');
    expect(await timers.command(round2, { type: 'takedown_start' })).toEqual({
      ok: false,
      code: 'CLOCK_STOPPED',
    });
    expect(await timers.command(round2, { type: 'takedown_reset' })).toEqual({
      ok: true,
    });
    expect(await timers.command(round2, { type: 'break_close' })).toEqual({
      ok: true,
    });
    expect(redis.strings.has(roundTimerKey(21, 3))).toBe(false);
    expect((await service.stateEvent()).state?.timerRound).toBe(2);
    timers.onModuleDestroy();
  });

  it('y tế: bắt đầu dừng đồng hồ chính (không còn tự hết giờ), dừng y tế không chạy lại, quỹ cộng dồn', async () => {
    jest.useFakeTimers({ now: START });
    const { service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    await jest.advanceTimersByTimeAsync(30_000);
    expect(
      await timers.medicalCommand(21, { type: 'medical_start', corner: 'red' }),
    ).toEqual({ ok: true });
    let view = (await service.stateEvent()).state;
    expect(view).toMatchObject({
      status: 'PAUSED',
      rem: 150,
      t0: null,
      med: { red: { base: 180, used: 0, on: true, t0: START + 30_000 } },
    });
    expect(view?.logs[0][3]).toBe('Y tế góc Đỏ: bắt đầu, dừng đồng hồ hiệp 1');
    // Đồng hồ chính đã dừng nên mốc hết hiệp 180 giây không còn hiệu lực.
    await jest.advanceTimersByTimeAsync(40_000);
    await timers.medicalCommand(21, { type: 'medical_stop', corner: 'red' });
    view = (await service.stateEvent()).state;
    expect(view).toMatchObject({
      status: 'PAUSED',
      med: { red: { used: 40, on: false, t0: null } },
    });
    await timers.medicalCommand(21, { type: 'medical_start', corner: 'blue' });
    await timers.medicalCommand(21, {
      type: 'medical_adjust',
      corner: 'blue',
      seconds: 5,
    });
    await timers.medicalCommand(21, { type: 'medical_start', corner: 'both' });
    view = (await service.stateEvent()).state;
    expect(view?.med).toMatchObject({
      blue: { base: 185, on: true },
      both: { base: 180, on: true },
    });
    timers.onModuleDestroy();
  });

  it('lệnh y tế: sai trận → STALE_COMMAND, chưa mở trận → NO_MATCH_OPEN, trận đã kết thúc → MATCH_ENDED', async () => {
    const { service, timers } = setup();
    const start = { type: 'medical_start', corner: 'red' } as const;
    expect(await timers.medicalCommand(21, start)).toEqual({
      ok: false,
      code: 'NO_MATCH_OPEN',
    });
    await service.open(21, 'open-a');
    expect(await timers.medicalCommand(24, start)).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    const result = parseMatchResult({ win_corner: 'RED' });
    if (!result) throw new Error('payload hợp lệ bị từ chối');
    await service.updateResult(21, result);
    expect(await timers.medicalCommand(21, start)).toEqual({
      ok: false,
      code: 'MATCH_ENDED',
    });
  });

  it('kết thúc trận: dừng luôn takedown, nghỉ giữa hiệp và mọi khối y tế đang chạy', async () => {
    jest.useFakeTimers({ now: START });
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    await timers.command(round1, { type: 'timer_start' });
    await timers.command(round1, { type: 'takedown_start' });
    await timers.medicalCommand(21, { type: 'medical_start', corner: 'red' });
    await timers.medicalCommand(21, { type: 'medical_start', corner: 'both' });
    await timers.command(round1, { type: 'break_start' });
    await jest.advanceTimersByTimeAsync(5_000);
    const result = parseMatchResult({ win_corner: 'BLUE' });
    if (!result) throw new Error('payload hợp lệ bị từ chối');
    expect(await service.updateResult(21, result)).toEqual({ ok: true });

    const { state } = await service.stateEvent();
    expect(state).toMatchObject({
      ended: true,
      td: { on: false, rem: 20 },
      brk: { on: false, shown: false },
      med: {
        red: { on: false, used: 5, t0: null },
        both: { on: false, t0: null },
      },
    });
    expect(timerOf(redis).takedown.isRunning).toBe(false);
    // Hẹn giờ takedown còn treo cũng không làm gì sau khi trận đã kết thúc.
    await jest.advanceTimersByTimeAsync(300_000);
    expect((await service.stateEvent()).state?.logs[0][3]).toBe(
      'Kết thúc trận: Xanh thắng',
    );
    timers.onModuleDestroy();
  });

  it('dữ liệu Redis cũ thiếu visible, frozenRemaining, medicalBoth: đọc được với giá trị mặc định, lệnh mới áp được', async () => {
    const { redis, service, timers } = setup();
    await service.open(21, 'open-a');
    const legacyTimer = timerOf(redis) as unknown as Record<string, unknown>;
    legacyTimer.breakTimer = {
      isRunning: false,
      durationSeconds: 60,
      lastStartedAt: null,
    };
    redis.strings.set(roundTimerKey(21, 1), JSON.stringify(legacyTimer));
    redis.strings.set(
      matchMedicalKey(21),
      JSON.stringify({
        medicalRed: {
          durationSeconds: 180,
          lastStartedAt: null,
          accumulated: 0,
          isRunning: false,
        },
        medicalBlue: {
          durationSeconds: 180,
          lastStartedAt: null,
          accumulated: 0,
          isRunning: false,
        },
      }),
    );
    const { state } = await service.stateEvent();
    expect(state?.brk).toMatchObject({ shown: false, frozen: null });
    expect(state?.med.both).toEqual({ base: 180, on: false, t0: null });
    expect(await timers.command(round1, { type: 'break_start' })).toEqual({
      ok: true,
    });
    expect(
      await timers.medicalCommand(21, {
        type: 'medical_start',
        corner: 'both',
      }),
    ).toEqual({ ok: true });
    expect((await service.stateEvent()).state).toMatchObject({
      brk: { shown: true },
      med: { both: { on: true } },
    });
    timers.onModuleDestroy();
  });
});

describe('MatchesService.nextMatch (tự sang trận kế)', () => {
  const finish = parseMatchResult({ win_corner: 'RED' });
  if (!finish) throw new Error('payload hợp lệ bị từ chối');

  // Bàn tạo PIN, máy gửi PIN + ghế, bàn duyệt; trả judgeId của ghế.
  async function seat(judges: JudgesService, position: number) {
    const { pin, judgeId } = await judges.createPin();
    const submitted = await judges.submitPin(
      `socket-${position}`,
      pin,
      position,
    );
    if (!('pendingToken' in submitted)) throw new Error('PIN bị từ chối');
    await judges.approve(submitted.pendingToken);
    return judgeId;
  }

  it('chưa mở trận → NO_MATCH_OPEN; khác trận đang mở → STALE_COMMAND; chưa kết thúc → MATCH_NOT_ENDED, không ghi gì', async () => {
    const { redis, service } = setup();
    expect(await service.nextMatch(21)).toEqual({
      ok: false,
      code: 'NO_MATCH_OPEN',
    });
    await service.open(21, 'open-a');
    expect(await service.nextMatch(24)).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    expect(await service.nextMatch(21)).toEqual({
      ok: false,
      code: 'MATCH_NOT_ENDED',
    });
    expect(redis.strings.get(SLOT_MATCH_KEY)).toBe('21');
    expect(redis.lists.get(OUTBOX_KEY)).toHaveLength(1);
  });

  it('mở trận kế: finish của trận cũ rồi open của trận mới, chép ghế, phiên ghế và phiếu hiệp 1 sang trận mới', async () => {
    const { redis, service, judges, scores } = setup();
    await service.open(21, 'open-a');
    const j1 = await seat(judges, 1);
    const j3 = await seat(judges, 3);
    expect(await service.updateResult(21, finish)).toEqual({ ok: true });

    expect(await service.nextMatch(21)).toEqual({ ok: true, next: 24 });
    expect(redis.strings.get(SLOT_MATCH_KEY)).toBe('24');
    const items = await service.outboxItems();
    expect(items.map((item) => item.kind)).toEqual(['open', 'finish', 'open']);
    const reopened = items[2];
    if (reopened.kind !== 'open') throw new Error('lệnh cuối phải là open');
    expect(reopened.matchId).toBe(24);
    const { openId } = reopened.body;
    expect(openId).toMatch(/^next-21-\d+$/);
    expect(openId.length).toBeLessThanOrEqual(64);

    const { state } = await service.stateEvent();
    expect(state).toMatchObject({
      matchId: '24',
      ended: false,
      round: 1,
      timerRound: 1,
      status: 'IDLE',
    });
    expect(state?.judges.map((seatView) => seatView.name)).toEqual([
      'Giám định J1',
      '',
      'Giám định J3',
    ]);
    expect(state?.rounds[1].J1?.state).toBe('scoring');
    expect(state?.rounds[1].J3?.state).toBe('scoring');
    expect(await judges.session(j1)).toMatchObject({
      matchId: 24,
      position: 1,
    });
    expect(await judges.session(j3)).toMatchObject({
      matchId: 24,
      position: 3,
    });
    expect((await redis.hGetAll(judgeSessionKey(j1))).matchId).toBe('24');
    expect((await redis.hGetAll(judgeScoreKey(24, 1, j1))).submitted).toBe(
      'false',
    );
    // Lệnh trễ từ màn trận cũ (J1 bấm trước khi sang trận) không ghi vào phiếu trận mới dù phiên ghế đã chuyển.
    expect(
      await scores.scoreUpdate(j1, {
        matchId: 21,
        round: 1,
        field: 'red_takedown',
        value: 5,
      }),
    ).toEqual({ ok: false, code: 'STALE_COMMAND' });
    expect(await scores.submit(j1, { matchId: 21, round: 1 })).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
    expect((await redis.hGetAll(judgeScoreKey(24, 1, j1))).submitted).toBe(
      'false',
    );
    // Giám định chấm được ngay ở trận mới.
    expect(
      await scores.scoreUpdate(j1, {
        matchId: 24,
        round: 1,
        field: 'red_takedown',
        value: 2,
      }),
    ).toEqual({ ok: true });
    // Bấm lần nữa từ màn trận cũ: trận cũ không còn là trận đang mở.
    expect(await service.nextMatch(21)).toEqual({
      ok: false,
      code: 'STALE_COMMAND',
    });
  });

  it('ghế đã hết phiên (Redis xoá theo TTL) không chép sang trận kế, phiên không được tạo lại', async () => {
    const { redis, service, judges } = setup();
    await service.open(21, 'open-a');
    const j1 = await seat(judges, 1);
    const j2 = await seat(judges, 2);
    await service.updateResult(21, finish);
    await redis.del(judgeSessionKey(j2));

    expect(await service.nextMatch(21)).toEqual({ ok: true, next: 24 });
    const { state } = await service.stateEvent();
    expect(state?.judges.map((seatView) => seatView.name)).toEqual([
      'Giám định J1',
      '',
      '',
    ]);
    expect(await judges.session(j1)).toMatchObject({ matchId: 24 });
    expect(await judges.session(j2)).toBeNull();
  });

  it('hết trận kế (không còn trận chờ đấu mở được) → next null, sàn giữ trận cũ', async () => {
    const { redis, service } = setup();
    await service.open(21, 'open-a');
    await service.updateResult(21, finish);
    expect(await service.nextMatch(21)).toEqual({ ok: true, next: 24 });
    await service.updateResult(24, finish);
    expect(await service.nextMatch(24)).toEqual({ ok: true, next: null });
    expect(redis.strings.get(SLOT_MATCH_KEY)).toBe('24');
    expect((await service.stateEvent()).state).toMatchObject({
      matchId: '24',
      ended: true,
    });
  });
});
