// Dùng: constructor(@Inject(REDIS_CLIENT) private redis: RedisClient) {} rồi this.redis.get('key').
// NestJS không có module Redis chính thức nên client được tạo bằng async provider.
import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from 'redis';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
export type RedisClient = Awaited<ReturnType<typeof connectRedis>>;

// Quá 10 giây chưa kết nối được thì dừng app, không treo.
const CONNECT_TIMEOUT_MS = 10_000;

export async function connectRedis(
  url: string,
  timeoutMs = CONNECT_TIMEOUT_MS,
) {
  const client = createClient({
    url,
    disableOfflineQueue: true, // mất kết nối thì lệnh báo lỗi ngay, không xếp hàng chờ
    socket: { reconnectStrategy: (retries) => Math.min(retries * 100, 2000) },
  });
  // Thiếu listener 'error' thì một lỗi mạng làm sập cả tiến trình. Chỉ log message, không log URL.
  client.on('error', (err: Error) =>
    new Logger('Redis').error(`Lỗi kết nối Redis: ${err.message}`),
  );

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Không kết nối được Redis sau ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    await Promise.race([client.connect(), timeout]);
    return client;
  } catch (err) {
    if (client.isOpen) client.destroy(); // dừng vòng thử lại chạy ngầm
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

@Global() // import một lần ở app.module, mọi service xin được REDIS_CLIENT
@Module({
  providers: [
    {
      provide: REDIS_CLIENT, // cất kết quả dưới nhãn REDIS_CLIENT
      inject: [ConfigService], // trước khi gọi hàm bên dưới, lấy ConfigService đưa vào làm tham số
      useFactory: (config: ConfigService) =>
        // Hàm tạo giá trị cho nhãn REDIS_CLIENT; Nest gọi một lần lúc khởi động và chờ kết nối xong.
        // Kết nối lỗi hoặc quá 10 giây thì app dừng khởi động (CONNECT_TIMEOUT_MS), không treo.
        connectRedis(config.getOrThrow<string>('REDIS_URL')), // đọc biến REDIS_URL trong .env
    },
  ],
  exports: [REDIS_CLIENT],
})

// OnApplicationShutdown để khi main.ts gọi app.enableShutdownHooks() thì Redis client được đóng, không treo tiến trình.
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClient) {}

  // Chỉ chạy khi main.ts gọi app.enableShutdownHooks().
  async onApplicationShutdown() {
    if (this.client.isOpen) await this.client.close();
  }
}
