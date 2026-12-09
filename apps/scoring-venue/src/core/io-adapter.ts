import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

// Socket.IO dùng chung server HTTP của venue và mở CORS cho đúng CORS_ORIGIN như enableCors; decorator
// @WebSocketGateway đọc lúc nạp module nên không lấy được env đã kiểm, phải đặt ở đây.
export class VenueIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly corsOrigin: string,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.corsOrigin },
    });
  }
}
