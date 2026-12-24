import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createProxyMiddleware,
  type RequestHandler,
} from 'http-proxy-middleware';
import { deleteIdentityHeaders } from './proxy';

// Đường WebSocket duy nhất đi qua gateway: Socket.IO điểm trực tiếp của scoring (SCORE_SOCKET_PATH bên scoring).
// Có "/" ở cuối: client Socket.IO luôn thêm, và server Socket.IO từ chối đường thiếu nó.
const SCORE_SOCKET_PATH = '/api/scoring/socket.io/';

// Chuyển WebSocket điểm trực tiếp sang scoring, đóng mọi đường khác. main.ts gắn `handleUpgrade` vào sự kiện 'upgrade'
// của server HTTP. Upgrade không đi qua app.use (không log, không kiểm JWT, không CORS), nên chỉ mở đúng một đường công
// khai chỉ xem này. Thêm đường WebSocket cần đăng nhập thì phải tự kiểm token ở đây.
@Injectable()
export class ScoreSocketProxy implements OnModuleDestroy {
  private readonly logger = new Logger(ScoreSocketProxy.name);
  private readonly clients = new Set<Duplex>();
  private readonly proxy: RequestHandler;

  constructor(config: ConfigService) {
    this.proxy = createProxyMiddleware({
      target: config.getOrThrow<string>('SCORING_URL'),
      xfwd: true,
      on: {
        // Một đầu đóng thì đóng luôn đầu kia. http-proxy chỉ nối dữ liệu hai chiều: scoring ngắt mà máy khách không đóng
        // phần của mình thì socket phía khách nằm lại mãi (server HTTP của Node cho phép đóng một nửa).
        proxyReqWs: (proxyReq, _req, client) => {
          proxyReq.once('socket', (upstream) => {
            upstream.once('close', () => client.destroySoon()); // gửi nốt dữ liệu cuối rồi mới đóng
            client.once('close', () => upstream.destroy());
            if (client.destroyed) upstream.destroy();
          });
        },
        error: (err: NodeJS.ErrnoException, _req, res) => {
          this.logger.warn(`scoring socket ${err.code ?? err.message}`);
          if ('destroy' in res) res.destroy();
        },
      },
    });
  }

  // Tắt gateway: ngắt người đang xem. Server HTTP chờ mọi kết nối đóng mới tắt xong, mà kết nối xem điểm thì mở mãi.
  onModuleDestroy(): void {
    this.clients.forEach((socket) => socket.destroy());
  }

  readonly handleUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void => {
    // Máy khách ngắt giữa chừng mà socket không có người nghe 'error' thì Node dừng cả gateway.
    socket.on('error', () => socket.destroy());
    if (req.url?.split('?', 1)[0] !== SCORE_SOCKET_PATH) {
      socket.destroy();
      return;
    }
    this.clients.add(socket);
    socket.once('close', () => this.clients.delete(socket));
    deleteIdentityHeaders(req);
    this.proxy.upgrade(req, socket as Socket, head);
  };
}
