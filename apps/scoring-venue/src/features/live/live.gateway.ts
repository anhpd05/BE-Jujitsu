import { Logger } from '@nestjs/common';
import {
  type OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { DeskService } from '../desk/desk.service';
import { LiveService } from './live.service';

// Vai của tab: desk = bàn trọng tài chính (cần token bàn), display = màn trình chiếu (không cần đăng nhập vì venue
// chỉ nghe 127.0.0.1).
const ROLES = ['desk', 'display'] as const;

// Kênh realtime của mọi tab trên laptop: server chỉ phát một sự kiện `state` (snapshot trận + giờ server + outbox) khi
// tab nối vào và sau mỗi thay đổi. Socket.IO nằm ở origin của venue (đường /socket.io), không theo prefix api/venue.
@WebSocketGateway()
export class LiveGateway implements OnGatewayConnection {
  private readonly logger = new Logger(LiveGateway.name);

  @WebSocketServer() private readonly server!: Server;

  constructor(
    private readonly liveService: LiveService,
    private readonly deskService: DeskService,
  ) {}

  // Kiểm vai trong handshake.auth {role, token}; sai vai hoặc bàn thiếu token còn hạn → báo `auth_error` rồi ngắt.
  async handleConnection(client: Socket): Promise<void> {
    const auth = client.handshake.auth as { role?: unknown; token?: unknown };
    const role = ROLES.find((r) => r === auth.role);
    const allowed =
      role === 'display' ||
      (role === 'desk' && (await this.deskService.isValid(auth.token)));
    if (!allowed) {
      client.emit('auth_error', {
        code: role ? 'DESK_TOKEN_INVALID' : 'ROLE_INVALID',
      });
      client.disconnect(true);
      return;
    }
    client.data.role = role;
    client.emit('state', await this.liveService.stateEvent());
  }

  // Phát trạng thái mới nhất cho mọi tab đang nối.
  async broadcast(): Promise<void> {
    try {
      this.server.emit('state', await this.liveService.stateEvent());
    } catch (err) {
      // Redis lỗi: tab giữ trạng thái cũ, lần phát sau sẽ đúng lại; không làm hỏng request đã ghi xong.
      this.logger.warn(
        `Không phát được state: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
