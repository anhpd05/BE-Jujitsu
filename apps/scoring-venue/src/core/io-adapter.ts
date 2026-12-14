import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

// Socket.IO dùng chung server HTTP của venue và chỉ nhận tab của FE: CORS không chặn transport WebSocket, nên
// allowRequest kiểm header Origin của handshake (trình duyệt luôn gửi, trang khác không giả được). Decorator
// @WebSocketGateway đọc lúc nạp module nên không lấy được env đã kiểm, phải đặt ở đây.
export class VenueIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly corsOrigins: string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const allowRequest: ServerOptions['allowRequest'] = (request, callback) =>
      callback(null, this.corsOrigins.includes(request.headers.origin ?? ''));
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.corsOrigins },
      allowRequest,
    });
  }
}
