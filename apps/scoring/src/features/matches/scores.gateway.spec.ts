import { Logger } from '@nestjs/common';
import type { Socket } from 'socket.io';
import { PG_INT_MAX, SCORE_PUSH_RETRY_MIN_MS } from '../../common/constants';
import type { MatchVisibilityService } from './match-visibility.service';
import type { MatchesService } from './matches.service';
import { parseMatchId, ScoresGateway } from './scores.gateway';

const sleeps: number[] = [];
jest.mock('node:timers/promises', () => ({
  setTimeout: async (ms: number) => {
    sleeps.push(ms);
  },
}));

// Chờ mọi promise đang dở chạy xong.
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Promise mở được từ bên ngoài, để dừng một bước đúng lúc cần thử.
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('ScoresGateway', () => {
  const isPublic = jest.fn();
  const getPublicScore = jest.fn();
  let changed: (matchId: number) => void;
  let rooms: Map<string, Set<FakeSocket>>;
  let gateway: ScoresGateway;

  // Socket giả giữ đúng phần gateway dùng: vào, rời phòng và ghi lại sự kiện nhận được.
  class FakeSocket {
    connected = true;
    data: Record<string, unknown> = {};
    received: [string, unknown][] = [];
    rooms: Set<string>;
    constructor(readonly id: string) {
      this.rooms = new Set([id]);
    }
    join(room: string) {
      this.rooms.add(room);
      rooms.set(room, (rooms.get(room) ?? new Set()).add(this));
    }
    leave(room: string) {
      this.rooms.delete(room);
      rooms.get(room)?.delete(this);
      if (rooms.get(room)?.size === 0) rooms.delete(room);
    }
  }
  const watch = (client: FakeSocket, body: unknown) =>
    gateway.watch(client as unknown as Socket, body);

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    sleeps.length = 0;
    rooms = new Map();
    isPublic.mockReset().mockResolvedValue(true);
    getPublicScore
      .mockReset()
      .mockImplementation(async (matchId: number) => ({ matchId }));
    gateway = new ScoresGateway(
      {
        getPublicScore,
        onChange: (listener: typeof changed) => {
          changed = listener;
          return () => undefined;
        },
      } as unknown as MatchesService,
      { isPublic } as unknown as MatchVisibilityService,
    );
    const members = (room: string) => [...(rooms.get(room) ?? [])];
    Object.assign(gateway, {
      server: {
        sockets: { adapter: { rooms } },
        to: (room: string) => ({
          emit: (event: string, data: unknown) =>
            members(room).forEach((s) => s.received.push([event, data])),
        }),
        in: (room: string) => ({
          socketsLeave: () => members(room).forEach((s) => s.leave(room)),
        }),
      },
    });
    gateway.afterInit();
  });
  afterEach(() => jest.restoreAllMocks());

  it('xem trận công khai → nhận điểm trong ack, rồi mọi máy trong phòng nhận mỗi lần điểm đổi', async () => {
    const [a, b, other] = ['a', 'b', 'c'].map((id) => new FakeSocket(id));
    await expect(watch(a, { matchId: 7 })).resolves.toEqual({
      ok: true,
      score: { matchId: 7 },
    });
    await watch(b, { matchId: 7 });
    await watch(other, { matchId: 8 });

    changed(7);
    await settle();
    expect(a.received).toEqual([['score', { matchId: 7 }]]);
    expect(b.received).toEqual([['score', { matchId: 7 }]]);
    expect(other.received).toEqual([]);
  });

  it('trận không công khai → MATCH_NOT_FOUND, không vào phòng, không đọc điểm', async () => {
    isPublic.mockResolvedValue(false);
    const client = new FakeSocket('a');
    await expect(watch(client, { matchId: 7 })).resolves.toEqual({
      ok: false,
      code: 'MATCH_NOT_FOUND',
    });
    expect(rooms.size).toBe(0);
    expect(getPublicScore).not.toHaveBeenCalled();
  });

  it('không hỏi được competition → SCORE_UNAVAILABLE, không vào phòng', async () => {
    isPublic.mockRejectedValue(new Error('sập'));
    await expect(watch(new FakeSocket('a'), { matchId: 7 })).resolves.toEqual({
      ok: false,
      code: 'SCORE_UNAVAILABLE',
    });
    expect(rooms.size).toBe(0);
  });

  it('bấm nhanh trận 7 rồi 8, trận 7 trả lời sau → chỉ ở phòng trận 8', async () => {
    const slow = createDeferred<boolean>();
    isPublic.mockImplementationOnce(() => slow.promise);
    const client = new FakeSocket('a');
    const first = watch(client, { matchId: 7 });
    await watch(client, { matchId: 8 });
    slow.resolve(true);
    await expect(first).resolves.toEqual({ ok: false, code: 'WATCH_REPLACED' });
    expect([...rooms.keys()]).toEqual(['match:8']);
  });

  it('máy ngắt khi đang hỏi quyền → không vào phòng', async () => {
    const slow = createDeferred<boolean>();
    isPublic.mockImplementationOnce(() => slow.promise);
    const client = new FakeSocket('a');
    const pending = watch(client, { matchId: 7 });
    client.connected = false;
    slow.resolve(true);
    await pending;
    expect(rooms.size).toBe(0);
  });

  it('giải bị ẩn khi đang xem → nhận hidden, không nhận điểm, ra khỏi phòng', async () => {
    const client = new FakeSocket('a');
    await watch(client, { matchId: 7 });
    isPublic.mockResolvedValue(false);
    changed(7);
    await settle();
    expect(client.received).toEqual([['hidden', { matchId: 7 }]]);
    expect(rooms.size).toBe(0);
  });

  it('giải bị ẩn đúng lúc máy đang đọc điểm để vào xem → không trả điểm, ra khỏi phòng', async () => {
    const reading = createDeferred<unknown>();
    getPublicScore.mockImplementationOnce(() => reading.promise);
    const client = new FakeSocket('a');
    const pending = watch(client, { matchId: 7 });
    await settle();
    isPublic.mockResolvedValue(false);
    reading.resolve({ matchId: 7 });
    await expect(pending).resolves.toEqual({
      ok: false,
      code: 'MATCH_NOT_FOUND',
    });
    expect(rooms.size).toBe(0);
  });

  it('giải bị ẩn đúng lúc đang đọc điểm để đẩy → không đẩy điểm, báo hidden', async () => {
    const client = new FakeSocket('a');
    await watch(client, { matchId: 7 });
    const reading = createDeferred<unknown>();
    getPublicScore.mockImplementationOnce(() => reading.promise);
    changed(7);
    await settle();
    isPublic.mockResolvedValue(false);
    reading.resolve({ matchId: 7 });
    await settle();
    expect(client.received).toEqual([['hidden', { matchId: 7 }]]);
  });

  it('competition lỗi đúng lượt chốt rồi hồi phục → tự thử lại, điểm mới nhất vẫn tới', async () => {
    const client = new FakeSocket('a');
    await watch(client, { matchId: 7 });
    isPublic
      .mockRejectedValueOnce(new Error('sập'))
      .mockRejectedValueOnce(new Error('sập'));
    getPublicScore.mockResolvedValue({ matchId: 7, status: 'finished' });
    changed(7);
    await settle();
    expect(sleeps).toEqual([
      SCORE_PUSH_RETRY_MIN_MS,
      SCORE_PUSH_RETRY_MIN_MS * 2,
    ]);
    expect(client.received).toEqual([
      ['score', { matchId: 7, status: 'finished' }],
    ]);
  });

  it('điểm đổi khi lượt trước đang đọc → đẩy thêm một lượt sau đó, không chạy song song', async () => {
    const client = new FakeSocket('a');
    await watch(client, { matchId: 7 });
    const reading = createDeferred<unknown>();
    getPublicScore
      .mockImplementationOnce(() => reading.promise)
      .mockResolvedValue({ rounds: 2 });
    changed(7);
    await settle();
    changed(7);
    changed(7);
    await settle();
    expect(client.received).toEqual([]);
    reading.resolve({ rounds: 1 });
    await settle();
    expect(client.received).toEqual([
      ['score', { rounds: 1 }],
      ['score', { rounds: 2 }],
    ]);
  });

  it('không ai xem → không hỏi competition; người xem bỏ đi khi đang thử lại → thôi', async () => {
    changed(7);
    await settle();
    expect(isPublic).not.toHaveBeenCalled();

    const client = new FakeSocket('a');
    await watch(client, { matchId: 7 });
    isPublic.mockClear().mockImplementation(async () => {
      client.leave('match:7');
      throw new Error('sập');
    });
    changed(7);
    await settle();
    expect(isPublic).toHaveBeenCalledTimes(1);
  });

  it.each([
    undefined,
    null,
    7,
    {},
    { matchId: '7' },
    { matchId: 0 },
    { matchId: 1.5 },
    { matchId: PG_INT_MAX + 1 },
  ])('parseMatchId từ chối %j', (body) => {
    expect(parseMatchId(body)).toBeNull();
  });
});
