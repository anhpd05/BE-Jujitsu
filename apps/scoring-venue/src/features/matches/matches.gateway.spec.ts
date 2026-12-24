import type { Socket } from 'socket.io';
import type { DeskService } from '../desk/desk.service';
import type { JudgesService } from './judges.service';
import { MatchesGateway } from './matches.gateway';
import type { MatchesService } from './matches.service';
import type { ScoresService } from './scores.service';
import type { TimersService } from './timers.service';
import type { IStateEvent } from './types/matches.types';

const REDIS_RESET = new Error('read ECONNRESET');

// Gateway với các service giả: `redisDown` quyết lệnh Redis nào báo lỗi (kiểm token bàn, đọc phiên ghế, đọc state).
function createGatewayWithMocks(
  redisDown: { deskToken?: boolean; judgeSession?: boolean; state?: boolean },
  deskTokenValid = true,
) {
  const judgeConnected = jest.fn();
  const judgeDisconnected = jest.fn();
  const matchesService = {
    exclusive: <T>(task: () => Promise<T>) => task(),
    stateEvent: async (): Promise<IStateEvent> => {
      if (redisDown.state) throw REDIS_RESET;
      return {
        state: null,
        serverNow: 0,
        outbox: { pending: 0, error: null, warning: null },
      };
    },
    judgeConnected,
    judgeDisconnected,
  } as unknown as MatchesService;
  const deskService = {
    isValid: async () => {
      if (redisDown.deskToken) throw REDIS_RESET;
      return deskTokenValid;
    },
  } as unknown as DeskService;
  const judgesService = {
    session: async (judgeId: unknown) => {
      if (redisDown.judgeSession) throw REDIS_RESET;
      return { judgeId, matchId: 1, position: 1 };
    },
    dropPending: async () => undefined,
  } as unknown as JudgesService;
  const gateway = new MatchesGateway(
    matchesService,
    {} as TimersService,
    judgesService,
    {} as ScoresService,
    deskService,
  );
  return { gateway, judgeConnected, judgeDisconnected };
}

// Socket giả của một tab nối vào: ghi lại sự kiện đã phát, lần ngắt kiểu "server đuổi" và lần đóng đường truyền.
function createTabSocket(role: string, token: string) {
  const emit = jest.fn();
  const disconnect = jest.fn();
  const closeTransport = jest.fn();
  const client = {
    handshake: { auth: { role, token } },
    data: {},
    emit,
    disconnect,
    conn: { close: closeTransport },
  } as unknown as Socket;
  return { client, emit, disconnect, closeTransport };
}

describe('MatchesGateway: Redis lỗi lúc tab nối vào', () => {
  // Nest gọi handleConnection / handleDisconnect mà bỏ qua promise trả về: promise bị reject là unhandled rejection,
  // Node dừng cả venue. Hai hàm này phải luôn resolve.
  it('kiểm token bàn gặp ECONNRESET: không reject, đóng đường truyền để tab tự nối lại, không báo auth_error', async () => {
    const { gateway } = createGatewayWithMocks({ deskToken: true });
    const tab = createTabSocket('desk', 'desk-token');

    await expect(gateway.handleConnection(tab.client)).resolves.toBeUndefined();
    await expect(gateway.handleDisconnect(tab.client)).resolves.toBeUndefined();

    expect(tab.closeTransport).toHaveBeenCalledTimes(1);
    // disconnect(true) là "server đuổi": socket.io phía FE không tự nối lại, tab kẹt offline.
    expect(tab.disconnect).not.toHaveBeenCalled();
    // auth_error làm FE xóa token bàn; Redis chập chờn không phải phiên hết hạn.
    expect(tab.emit).not.toHaveBeenCalledWith('auth_error', expect.anything());
  });

  it('đọc state gặp ECONNRESET sau khi giám định đã vào: không reject, máy đó được tính rời đi khi ngắt', async () => {
    const { gateway, judgeConnected, judgeDisconnected } =
      createGatewayWithMocks({ state: true });
    const tab = createTabSocket('judge', 'judge-1');

    await expect(gateway.handleConnection(tab.client)).resolves.toBeUndefined();
    await expect(gateway.handleDisconnect(tab.client)).resolves.toBeUndefined();

    expect(tab.closeTransport).toHaveBeenCalledTimes(1);
    expect(judgeConnected).toHaveBeenCalledWith('judge-1');
    expect(judgeDisconnected).toHaveBeenCalledWith('judge-1');
  });

  it('lệnh từ tab có vai lỗi vì Redis: ack VENUE_ERROR, không reject', async () => {
    const { gateway } = createGatewayWithMocks({ judgeSession: true });
    const tab = createTabSocket('judge', 'judge-1');
    await gateway.handleConnection(tab.client);

    await expect(gateway.timerStart(tab.client, {})).resolves.toEqual({
      ok: false,
      code: 'VENUE_ERROR',
    });
  });

  it('token bàn hết hạn (Redis vẫn chạy): vẫn báo auth_error và đuổi tab như trước', async () => {
    const { gateway } = createGatewayWithMocks({}, false);
    const tab = createTabSocket('desk', 'old-token');

    await gateway.handleConnection(tab.client);

    expect(tab.emit).toHaveBeenCalledWith('auth_error', {
      code: 'DESK_TOKEN_INVALID',
    });
    expect(tab.disconnect).toHaveBeenCalledWith(true);
    expect(tab.closeTransport).not.toHaveBeenCalled();
  });
});
