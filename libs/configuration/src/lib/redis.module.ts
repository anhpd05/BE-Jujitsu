// KẾT NỐI REDIS — cho service dùng Redis của chính nó (scoring, commerce). Chưa app nào dùng.
//
//   ① env.validation.ts   composeEnv(..., redisEnv)          ← kiểm REDIS_URL lúc khởi động
//   ② app.module.ts       imports: [ConfigModule.forRoot(...), RedisModule]
//                          RedisModule tự lấy REDIS_URL đã kiểm từ ConfigService rồi kết nối
//   ③ xxx.service.ts      constructor(@Inject(REDIS_CLIENT) private redis: RedisClient) {}
//                          this.redis.get('key')              ← dùng luôn, không tự tạo kết nối
//
// NestJS không có module Redis client chính thức, nên tạo bằng async provider
// (docs.nestjs.com, fundamentals/async-providers). Thư viện: node-redis (D15).
import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from 'redis';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT'); // ← "tên" để xin client qua @Inject(REDIS_CLIENT)
export type RedisClient = Awaited<ReturnType<typeof connectRedis>>; // ← kiểu của client thật mà connectRedis tạo

const CONNECT_TIMEOUT_MS = 10_000; //   ← lúc khởi động: quá 10 giây chưa kết nối được thì dừng app, không treo
const CLOSE_TIMEOUT_MS = 3000; //       ← lúc tắt app: đóng quá 3 giây thì cắt, kịp trước khi Docker giết tiến trình
const MAX_RECONNECT_DELAY_MS = 2000; // ← đang chạy mà mất kết nối: thử lại, chờ tối đa 2 giây giữa các lần

const logger = new Logger('Redis');

// Thời gian chờ trước lần kết nối lại thứ `retries`: 50ms, 100ms, 200ms, ... tối đa 2s,
// cộng ngẫu nhiên 0-199ms ← để nhiều bản service không cùng ập vào khi Redis vừa lên lại.
export function reconnectDelay(retries: number): number {
  return (
    Math.min(2 ** retries * 50, MAX_RECONNECT_DELAY_MS) +
    Math.floor(Math.random() * 200)
  );
}

// Hẹn giờ: sau `ms` thì báo lỗi. Dùng để "đua" với việc kết nối/đóng: cái nào xong trước thì thắng.
function rejectAfter(
  ms: number,
  message: string,
): { promise: Promise<never>; cancel: () => void } {
  let timer: NodeJS.Timeout | undefined;
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

export async function connectRedis(
  url: string,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
) {
  const client = createClient({
    url,
    disableOfflineQueue: true, // ← mất kết nối thì lệnh báo lỗi NGAY (service trả 503), không xếp hàng chờ mãi
    socket: { reconnectStrategy: reconnectDelay }, // ← tự kết nối lại theo nhịp ở trên
  });
  // ⚠ Bắt buộc có listener 'error': thiếu thì một lỗi mạng làm SẬP cả tiến trình Node.
  // Chỉ log message, không log URL.
  client.on('error', (err: Error) =>
    logger.error(`Lỗi kết nối Redis: ${err.message}`),
  );

  const timeout = rejectAfter(
    connectTimeoutMs,
    `Không kết nối được Redis sau ${connectTimeoutMs} ms`,
  );
  try {
    await Promise.race([client.connect(), timeout.promise]); // ← kết nối đua với hẹn giờ 10 giây
    return client;
  } catch (err) {
    if (client.isOpen) {
      client.destroy(); // ← thua giờ: dừng vòng thử lại chạy ngầm để tiến trình thoát được
    }
    throw err; //         ← app dừng với lỗi rõ ràng (exit 1)
  } finally {
    timeout.cancel();
  }
}

// Đóng kết nối khi app tắt (Ctrl+C, docker stop). Chỉ chạy khi main.ts gọi app.enableShutdownHooks().
@Injectable()
export class RedisShutdown implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClient) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.client.isOpen) {
      return;
    }
    const timeout = rejectAfter(CLOSE_TIMEOUT_MS, 'Đóng Redis quá hạn');
    try {
      await Promise.race([this.client.close(), timeout.promise]); // ← close() chờ lệnh đang chạy xong, nhưng không tự có hạn
    } catch {
      logger.warn(`Đóng Redis quá ${CLOSE_TIMEOUT_MS} ms, cắt kết nối`);
      this.client.destroy(); // ← quá 3 giây: cắt ngay
    } finally {
      timeout.cancel();
    }
  }
}

@Global() // ← import một lần ở app.module, mọi service trong app đều xin được REDIS_CLIENT
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService], //                       ← "NestJS ơi, đưa tôi cái tủ"
      useFactory: (config: ConfigService) =>
        connectRedis(config.getOrThrow<string>('REDIS_URL')), // ← mở tủ lấy REDIS_URL đã kiểm, rồi kết nối
    },
    RedisShutdown,
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}
