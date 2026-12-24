import { setImmediate as nextTick } from 'node:timers/promises';
import type { ConfigService } from '@nestjs/config';
import type { RedisClient } from '@org/configuration/redis.module';
import { OUTBOX_ERROR_KEY, OUTBOX_WARNING_KEY } from '../../common/constants';
import type { MatchesService } from './matches.service';
import {
  classifyResponse,
  OutboxService,
  outboxRequest,
  retryDelay,
} from './outbox.service';
import type { IMatchSnapshot, OutboxItem } from './types/matches.types';

const KEY = 'k'.repeat(32);
const WRITER = 'https://writer.test/api/scoring/venue/';
const match: IMatchSnapshot = {
  eventId: 10,
  bout: 10,
  category: 'Nam -69kg',
  round: 'Vòng tròn',
  red: { name: 'Đỏ', club: 'CLB A' },
  blue: { name: 'Xanh', club: 'CLB B' },
};
const open: OutboxItem = {
  kind: 'open',
  matchId: 24,
  body: { openId: 'o1', match },
};
const round: OutboxItem = {
  kind: 'round',
  matchId: 24,
  round: 1,
  body: { openId: 'o1', judges: [] },
};
const finish: OutboxItem = {
  kind: 'finish',
  matchId: 24,
  body: {
    openId: 'o1',
    winCorner: 'RED',
    resultType: 'DECISION',
    finishRound: 1,
    finishTime: '05:00',
    description: null,
    match,
  },
};
const abort: OutboxItem = {
  kind: 'abort',
  matchId: 21,
  body: { openId: 'open-a' },
};

type Reply = number | Error | { status: number; code: string };

// Redis giả (chỉ các lệnh vòng gửi dùng), MatchesService giả (onChange / notify như thật), writer giả qua fetch:
// `replies` là trả lời lần lượt cho từng lần gọi (số = mã HTTP, Error = mất mạng, object = lỗi kèm mã), hết thì trả 200.
function setup(replies: Reply[] = [], send: 'on' | 'off' = 'on') {
  const strings = new Map<string, string>();
  const list: string[] = [];
  const redis = {
    get: async (key: string) => strings.get(key) ?? null,
    set: async (key: string, value: string) => strings.set(key, value),
    del: async (key: string) => (strings.delete(key) ? 1 : 0),
    lIndex: async (_key: string, index: number) => list[index] ?? null,
    lPop: async () => list.shift() ?? null,
  } as unknown as RedisClient;
  const listeners = new Set<() => void>();
  const matches = {
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => listeners.forEach((listener) => listener()),
    outboxStatus: async () => ({
      pending: list.length,
      error: strings.get(OUTBOX_ERROR_KEY) ?? null,
      warning: strings.get(OUTBOX_WARNING_KEY) ?? null,
    }),
  } as unknown as MatchesService;
  const env: Record<string, string> = {
    OUTBOX_SEND: send,
    WRITER_URL: WRITER,
    VENUE_API_KEY: KEY,
  };
  const config = {
    getOrThrow: (name: string) => env[name],
  } as unknown as ConfigService;
  const calls: { method: string; url: string; key: string; body: unknown }[] =
    [];
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url, init?: RequestInit) => {
      calls.push({
        method: init?.method ?? 'GET',
        url: String(url),
        key: (init?.headers as Record<string, string>)['x-venue-key'],
        body: JSON.parse(String(init?.body)),
      });
      const reply = replies.shift() ?? 200;
      if (reply instanceof Error) throw reply;
      const { status, code } =
        typeof reply === 'number'
          ? { status: reply, code: 'MATCH_ALREADY_FINISHED' }
          : reply;
      // Writer thật: lỗi có `code`, xác nhận có `matchId` của trận trong đường dẫn.
      const matchId = Number(String(url).split('/matches/')[1].split('/')[0]);
      const body = status >= 400 ? { code } : { matchId };
      return new Response(JSON.stringify(body), { status });
    });
  const service = new OutboxService(redis, matches, config);
  const enqueue = (...items: OutboxItem[]) =>
    list.push(...items.map((item) => JSON.stringify(item)));
  return { service, matches, strings, list, calls, enqueue };
}

// Chờ vòng gửi chạy hết các await đang dở (setImmediate không bị giả).
async function settle() {
  for (let i = 0; i < 10; i++) await nextTick();
}

describe('OutboxService', () => {
  let service: OutboxService | undefined;

  beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate'] }));
  afterEach(() => {
    service?.onModuleDestroy();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('gửi từ đầu hàng theo đúng thứ tự open → round → finish, 2xx thì bỏ lệnh khỏi hàng', async () => {
    const t = setup();
    service = t.service;
    t.enqueue(open, round, finish);
    t.service.onApplicationBootstrap();
    await settle();

    const base = 'https://writer.test/api/scoring/venue/matches/24';
    expect(t.calls.map((c) => [c.method, c.url])).toEqual([
      ['POST', `${base}/open`],
      ['PUT', `${base}/rounds/1`],
      ['POST', `${base}/finish`],
    ]);
    expect(t.calls.every((c) => c.key === KEY)).toBe(true);
    expect(t.calls[2].body).toEqual(finish.body);
    expect(t.list).toEqual([]);
  });

  it('lệnh xếp sau khi khởi động được gửi khi trận đổi', async () => {
    const t = setup();
    service = t.service;
    t.service.onApplicationBootstrap();
    await settle();
    t.enqueue(round);
    t.matches.notify();
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.list).toEqual([]);
  });

  it('mất mạng hoặc 5xx: giữ lệnh, gửi lại sau 1 s rồi 2 s, không gửi dồn theo thao tác trên bàn', async () => {
    const t = setup([new TypeError('fetch failed'), 503]);
    service = t.service;
    t.enqueue(open, round);
    t.service.onApplicationBootstrap();
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.list).toHaveLength(2);

    t.matches.notify();
    await jest.advanceTimersByTimeAsync(999);
    await settle();
    expect(t.calls).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(1);
    await settle();
    expect(t.calls).toHaveLength(2);
    expect(t.list).toHaveLength(2);

    await jest.advanceTimersByTimeAsync(2000);
    await settle();
    expect(t.calls.map((c) => c.url.split('/').pop())).toEqual([
      'open',
      'open',
      'open',
      '1',
    ]);
    expect(t.list).toEqual([]);
  });

  it('4xx: dừng hàng và ghi lý do; lệnh sau không gửi tới khi bàn bấm Gửi lại', async () => {
    const t = setup([409]);
    service = t.service;
    t.enqueue(open, round);
    t.service.onApplicationBootstrap();
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.list).toHaveLength(2);
    expect(t.strings.get(OUTBOX_ERROR_KEY)).toBe(
      'Lệnh mở trận 24 bị cloud từ chối (409 MATCH_ALREADY_FINISHED)',
    );

    t.matches.notify();
    await settle();
    expect(t.calls).toHaveLength(1);

    const status = await t.service.retry();
    expect(status.error).toBeNull();
    await settle();
    expect(t.calls).toHaveLength(3);
    expect(t.list).toEqual([]);
  });

  it('lệnh rời trận bị 409 STALE_OPEN_ID: bỏ lệnh, ghi cảnh báo, gửi tiếp lệnh sau; bàn bấm Đã xem thì xóa cảnh báo', async () => {
    const t = setup([{ status: 409, code: 'STALE_OPEN_ID' }]);
    service = t.service;
    t.enqueue(abort, open);
    t.service.onApplicationBootstrap();
    await settle();
    expect(t.calls.map((c) => c.url.split('/').pop())).toEqual([
      'abort',
      'open',
    ]);
    expect(t.list).toEqual([]);
    expect(t.strings.has(OUTBOX_ERROR_KEY)).toBe(false);
    expect(t.strings.get(OUTBOX_WARNING_KEY)).toBe(
      'Rời trận 21 không có tác dụng: trên cloud trận đang do lần mở khác giữ',
    );

    const status = await t.service.clearWarning();
    expect(status.warning).toBeNull();
  });

  it('OUTBOX_SEND=off: chỉ xếp hàng, không gửi', async () => {
    const t = setup([], 'off');
    service = t.service;
    t.enqueue(open);
    t.service.onApplicationBootstrap();
    t.matches.notify();
    await settle();
    expect(t.calls).toHaveLength(0);
    expect(t.list).toHaveLength(1);
  });

  it('lệnh đã ghi vào Redis mà vòng gửi không được báo: nhịp tự kiểm vẫn gửi', async () => {
    const t = setup();
    service = t.service;
    t.service.onApplicationBootstrap();
    await settle();
    t.enqueue(finish);
    await jest.advanceTimersByTimeAsync(15_000);
    await settle();
    expect(t.calls).toHaveLength(1);
    expect(t.list).toEqual([]);
  });
});

describe('retryDelay, classifyResponse', () => {
  it('lệnh abort: POST …/matches/:id/abort; writer xác nhận thì đã gửi, trận đã xong trên cloud thì dừng hàng', () => {
    expect(outboxRequest(abort, 'http://w/api/scoring/venue/')).toEqual({
      method: 'POST',
      url: 'http://w/api/scoring/venue/matches/21/abort',
    });
    expect(classifyResponse(abort, 200, { matchId: 21 })).toEqual({
      kind: 'sent',
    });
    const refused = classifyResponse(abort, 409, {
      code: 'MATCH_ALREADY_FINISHED',
    });
    expect(refused.kind).toBe('stop');
    expect(refused.kind === 'stop' && refused.message).toContain(
      'Lệnh rời trận 21',
    );
  });

  it('STALE_OPEN_ID chỉ được bỏ qua với lệnh rời trận; phiếu hiệp, kết quả mang mã cũ vẫn dừng hàng', () => {
    const stale = { code: 'STALE_OPEN_ID' };
    expect(classifyResponse(abort, 409, stale).kind).toBe('skip');
    expect(classifyResponse(round, 409, stale).kind).toBe('stop');
    expect(classifyResponse(finish, 409, stale).kind).toBe('stop');
  });

  it('chờ 1, 2, 4, 8 rồi giữ ở 15 giây', () => {
    expect([0, 1, 2, 3, 4, 9].map(retryDelay)).toEqual([
      1000, 2000, 4000, 8000, 15000, 15000,
    ]);
  });

  it('408, 429 là lỗi tạm; 401 (sai khóa) dừng hàng', () => {
    expect(classifyResponse(round, 408, undefined).kind).toBe('retry');
    expect(classifyResponse(round, 429, undefined).kind).toBe('retry');
    expect(classifyResponse(round, 401, { code: 'UNAUTHORIZED' })).toEqual({
      kind: 'stop',
      message: 'Phiếu hiệp 1 trận 24 bị cloud từ chối (401 UNAUTHORIZED)',
    });
  });

  it('2xx chỉ là đã gửi khi writer xác nhận đúng trận; trang lạ hay chuyển hướng thì dừng hàng, không bỏ lệnh', () => {
    expect(classifyResponse(round, 200, { matchId: 24 })).toEqual({
      kind: 'sent',
    });
    expect(classifyResponse(round, 200, undefined)).toEqual({
      kind: 'stop',
      message:
        'Phiếu hiệp 1 trận 24: cloud trả 200 nhưng không phải xác nhận của writer',
    });
    expect(classifyResponse(round, 200, { matchId: 25 }).kind).toBe('stop');
    expect(classifyResponse(open, 302, undefined)).toEqual({
      kind: 'stop',
      message: 'Lệnh mở trận 24 bị chuyển hướng (302), kiểm lại WRITER_URL',
    });
  });
});
