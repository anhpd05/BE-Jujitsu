import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { DeskService } from '../desk/desk.service';
import { parseTimerCommand, TIMER_EVENTS } from './clock';
import { type CommandAck, LiveService } from './live.service';

// Vai của tab: desk = bàn trọng tài chính, Tablet (cần token bàn), display = màn trình chiếu (không cần đăng nhập vì
// venue chỉ nghe 127.0.0.1).
const ROLES = ['desk', 'display'] as const;
type VenueRole = (typeof ROLES)[number];

/** Ack của lệnh socket: lệnh của venue, hoặc lỗi chung (sai vai, payload sai, Redis lỗi). */
type SocketAck =
  | CommandAck
  | {
      ok: false;
      code: 'DESK_TOKEN_INVALID' | 'COMMAND_INVALID' | 'VENUE_ERROR';
    };

// Kênh realtime của mọi tab trên laptop. Server phát một sự kiện `state` (trận + giờ server + outbox) khi tab nối vào
// và sau mỗi thay đổi. Bàn gửi lệnh đồng hồ bằng sự kiện tên giống MMA (timer_start…), nhận ack {ok, code}.
// Socket.IO nằm ở origin của venue (đường /socket.io), không theo prefix api/venue.
@WebSocketGateway()
export class LiveGateway implements OnGatewayConnection, OnGatewayInit {
  private readonly logger = new Logger(LiveGateway.name);

  @WebSocketServer() private readonly server!: Server;

  constructor(
    private readonly liveService: LiveService,
    private readonly deskService: DeskService,
  ) {}

  // Dữ liệu trận đổi (lệnh, mở trận, hết giờ) → phát cho mọi tab.
  afterInit() {
    this.liveService.onChange(() => void this.broadcast());
  }

  // Kiểm vai trong handshake.auth {role, token}; sai vai hoặc bàn thiếu token còn hạn → báo `auth_error` rồi ngắt.
  // Lệnh có thể tới trước khi kiểm xong (tab nối lại rồi bấm ngay), nên lệnh chờ chính promise này thay vì đọc vai.
  async handleConnection(client: Socket): Promise<void> {
    const role: Promise<VenueRole | null> = this.authenticate(client);
    client.data.role = role;
    if (!(await role)) {
      client.disconnect(true);
      return;
    }
    client.emit('state', await this.liveService.stateEvent());
  }

  private async authenticate(client: Socket): Promise<VenueRole | null> {
    const auth = client.handshake.auth as { role?: unknown; token?: unknown };
    const role = ROLES.find((r) => r === auth.role);
    const allowed =
      role === 'display' ||
      (role === 'desk' && (await this.deskService.isValid(auth.token)));
    if (!allowed) {
      client.emit('auth_error', {
        code: role ? 'DESK_TOKEN_INVALID' : 'ROLE_INVALID',
      });
      return null;
    }
    client.data.token = auth.token;
    return role ?? null;
  }

  @SubscribeMessage('timer_start')
  timerStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_start', payload);
  }

  @SubscribeMessage('timer_pause')
  timerPause(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_pause', payload);
  }

  @SubscribeMessage('timer_reset')
  timerReset(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_reset', payload);
  }

  @SubscribeMessage('timer_adjust')
  timerAdjust(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_adjust', payload);
  }

  @SubscribeMessage('timer_set_duration')
  timerSetDuration(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_set_duration', payload);
  }

  // Phát trạng thái mới nhất cho mọi tab đang nối.
  async broadcast(): Promise<void> {
    try {
      this.server.emit('state', await this.liveService.stateEvent());
    } catch (err) {
      // Redis lỗi: tab giữ trạng thái cũ, lần phát sau sẽ đúng lại; không làm hỏng lệnh đã ghi xong.
      this.logger.warn(`Không phát được state: ${errorText(err)}`);
    }
  }

  // Chỉ vai desk có token còn hạn (kiểm lại mỗi lệnh: "Rời bàn" hay hết 24 giờ thì lệnh sau bị từ chối).
  private async runTimer(
    client: Socket,
    event: (typeof TIMER_EVENTS)[number],
    payload: unknown,
  ): Promise<SocketAck> {
    try {
      const role = await (client.data.role as Promise<VenueRole | null>);
      if (
        role !== 'desk' ||
        !(await this.deskService.isValid(client.data.token))
      )
        return { ok: false, code: 'DESK_TOKEN_INVALID' };
      const parsed = parseTimerCommand(event, payload);
      if (!parsed) return { ok: false, code: 'COMMAND_INVALID' };
      return await this.liveService.command(parsed.target, parsed.command);
    } catch (err) {
      this.logger.error(`Lệnh ${event} lỗi: ${errorText(err)}`);
      return { ok: false, code: 'VENUE_ERROR' };
    }
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
