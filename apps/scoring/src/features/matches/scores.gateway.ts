import { setTimeout as sleep } from 'node:timers/promises';
import { Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Public } from '@org/guards/auth.guard';
import type { Server, Socket } from 'socket.io';
import {
  PG_INT_MAX,
  SCORE_PUSH_RETRY_MAX_MS,
  SCORE_PUSH_RETRY_MIN_MS,
  SCORE_SOCKET_MAX_MESSAGE_BYTES,
  SCORE_SOCKET_PATH,
} from '../../common/constants';
import { MatchVisibilityService } from './match-visibility.service';
import { MatchesService } from './matches.service';
import type { WatchAck } from './types/matches.types';

// Phòng Socket.IO gồm mọi máy đang xem một trận.
const roomOf = (matchId: number) => `match:${matchId}`;

// Kênh điểm trực tiếp cho app khán giả, không cần đăng nhập, chỉ xem: máy khách gửi đúng một lệnh `watch { matchId }`,
// nhận trọn bảng điểm trong ack, rồi nhận sự kiện `score` (IPublicScore) mỗi khi bàn mở trận, duyệt hoặc sửa hiệp, hủy,
// chốt. Giải bị ẩn khi đang xem thì nhận `hidden { matchId }` và bị đưa ra khỏi phòng.
// Chỉ dùng transport websocket: polling cần nhiều request về đúng một bản và cần CORS.
// shortcut: phòng nằm trong bộ nhớ, đúng khi scoring chạy một bản; chạy nhiều bản thì cần Redis adapter.
@Public()
@WebSocketGateway({
  path: SCORE_SOCKET_PATH,
  transports: ['websocket'],
  serveClient: false,
  maxHttpBufferSize: SCORE_SOCKET_MAX_MESSAGE_BYTES,
})
export class ScoresGateway implements OnGatewayInit, OnModuleDestroy {
  private readonly logger = new Logger(ScoresGateway.name);
  // Trận đang đẩy điểm. `dirty` = còn thay đổi chưa đẩy; mỗi trận chỉ một vòng đẩy nên bản cũ không ra sau bản mới.
  private readonly pushing = new Map<number, { dirty: boolean }>();
  private stopListening?: () => void;
  private closed = false;

  @WebSocketServer() private readonly server!: Server;

  constructor(
    private readonly matches: MatchesService,
    private readonly visibility: MatchVisibilityService,
  ) {}

  afterInit(): void {
    this.stopListening = this.matches.onChange((matchId) => this.push(matchId));
  }

  onModuleDestroy(): void {
    this.closed = true;
    this.stopListening?.();
  }

  // Bắt đầu xem một trận; mỗi máy xem một trận, gọi lại thì rời trận cũ. Không bao giờ reject.
  // App phải gọi lại sau mỗi lần nối lại: server không nhớ máy đã ngắt.
  @SubscribeMessage('watch')
  async watch(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<WatchAck> {
    const matchId = parseMatchId(body);
    if (matchId === null) return { ok: false, code: 'COMMAND_INVALID' };

    // Lượt xem mới thay lượt cũ. Các bước dưới có chờ, nên trước khi vào phòng phải kiểm lượt này còn là lượt mới nhất
    // (bấm nhanh hai trận) và máy còn nối (vào phòng sau khi đã ngắt thì không ai dọn phòng).
    const turn = {};
    const isCurrent = () => client.connected && client.data.watchTurn === turn;
    this.leaveRooms(client);
    client.data.watchTurn = turn;
    try {
      const visible = await this.visibility.isPublic(matchId);
      if (!isCurrent()) return { ok: false, code: 'WATCH_REPLACED' };
      if (!visible) return { ok: false, code: 'MATCH_NOT_FOUND' };
      // Vào phòng trước, đọc điểm sau: điểm đổi đúng lúc đang đọc thì vẫn được đẩy tới.
      await client.join(roomOf(matchId));
      const score = await this.matches.getPublicScore(matchId);
      // Hỏi lại ngay trước khi trả (thường có sẵn câu trả lời đã nhớ): Mongo đọc chậm thì giải có thể vừa bị ẩn.
      const stillVisible = await this.visibility.isPublic(matchId);
      if (!isCurrent()) return { ok: false, code: 'WATCH_REPLACED' };
      if (!stillVisible) {
        this.leaveRooms(client);
        return { ok: false, code: 'MATCH_NOT_FOUND' };
      }
      return { ok: true, score };
    } catch (err) {
      this.logger.warn(`Chưa mở được điểm trận ${matchId}: ${String(err)}`);
      if (!isCurrent()) return { ok: false, code: 'WATCH_REPLACED' };
      this.leaveRooms(client);
      return { ok: false, code: 'SCORE_UNAVAILABLE' };
    }
  }

  // Rời mọi phòng trận (giữ phòng riêng mang tên socket.id của Socket.IO).
  private leaveRooms(client: Socket): void {
    for (const room of client.rooms) {
      if (room !== client.id) void client.leave(room);
    }
  }

  // Điểm của trận vừa đổi. Gọi ngay trong lệnh của bàn trọng tài nên chỉ đánh dấu rồi trả về, không chờ, không ném lỗi.
  private push(matchId: number): void {
    const current = this.pushing.get(matchId);
    if (current) current.dirty = true;
    else void this.runPush(matchId);
  }

  // Đẩy tới khi hết thay đổi. Lỗi thì giữ thay đổi và thử lại, vì sau lượt chốt trận không còn lượt nào khác bù cho nó.
  // Phòng trống thì thôi: người vào sau tự đọc điểm mới nhất.
  private async runPush(matchId: number): Promise<void> {
    const state = { dirty: true };
    this.pushing.set(matchId, state);
    let retryMs = SCORE_PUSH_RETRY_MIN_MS;
    while (state.dirty && !this.closed && this.hasViewers(matchId)) {
      state.dirty = false;
      try {
        await this.pushOnce(matchId);
        retryMs = SCORE_PUSH_RETRY_MIN_MS;
      } catch (err) {
        state.dirty = true;
        this.logger.warn(
          `Chưa đẩy được điểm trận ${matchId}, thử lại sau ${retryMs} ms: ${String(err)}`,
        );
        // ref: false để lượt chờ không giữ tiến trình lại khi tắt service.
        await sleep(retryMs, undefined, { ref: false });
        retryMs = Math.min(retryMs * 2, SCORE_PUSH_RETRY_MAX_MS);
      }
    }
    this.pushing.delete(matchId);
  }

  private async pushOnce(matchId: number): Promise<void> {
    const room = roomOf(matchId);
    const score = await this.matches.getPublicScore(matchId);
    // Hỏi quyền sau khi đọc, ngay trước khi gửi: đọc chậm cũng không đẩy điểm bằng câu trả lời đã hết hạn.
    if (await this.visibility.isPublic(matchId)) {
      this.server.to(room).emit('score', score);
      return;
    }
    this.server.to(room).emit('hidden', { matchId });
    this.server.in(room).socketsLeave(room);
  }

  private hasViewers(matchId: number): boolean {
    return this.server.sockets.adapter.rooms.has(roomOf(matchId));
  }
}

// Mã trận trong lệnh `watch`, null khi sai khuôn. ValidationPipe toàn cục không chạy ở kênh socket nên kiểm tay.
export function parseMatchId(body: unknown): number | null {
  if (typeof body !== 'object' || body === null || !('matchId' in body))
    return null;
  const { matchId } = body;
  return typeof matchId === 'number' &&
    Number.isInteger(matchId) &&
    matchId >= 1 &&
    matchId <= PG_INT_MAX
    ? matchId
    : null;
}
