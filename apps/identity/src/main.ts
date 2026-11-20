// KHỞI ĐỘNG VÀ TẮT identity
//
//   NestFactory.create(AppModule)     ← chạy ① ② ③ trong app.module.ts: kiểm env → kết nối DB
//        │ lỗi bất kỳ ──────────────────────────────────────────────┐
//        ▼                                                         │
//   enableShutdownHooks()             ← để lúc tắt app đóng DB đúng cách │
//   listen(PORT)                      ← PORT đã kiểm ở ①, là số        │
//                                                                  ▼
//   bootstrap().catch                 ← mọi lỗi khởi động về đây: log rồi thoát mã 1
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';

async function bootstrap() {
  // abortOnError: false ← mặc định Nest tự log rồi thoát khi dựng module lỗi, nên .catch bên dưới
  // không bao giờ chạy. Tắt đi để env sai, DB không lên, cổng bị chiếm... đều về cùng một chỗ.
  const app = await NestFactory.create(AppModule, { abortOnError: false });

  // ← nghe tín hiệu tắt (Ctrl+C, docker stop) để Nest đóng kết nối DB trước khi thoát.
  //   Trên Windows SIGTERM không hoạt động, Ctrl+C (SIGINT) thì có (docs NestJS).
  app.enableShutdownHooks();

  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  const port = app.get(ConfigService).getOrThrow<number>('PORT'); // ← mở tủ, lấy PORT đã kiểm (số, mặc định 3001)
  await app.listen(port);

  // Báo cho Nx biết server đã sẵn sàng (khi chạy `nx serve`); code do generator của Nx sinh.
  if (process.env.NX_READY_SIGNAL_SOCKET) {
    try {
      // Function keeps TypeScript and bundlers from rewriting or bundling the import
      const load = new Function('s', 'return import(s)') as (
        s: string,
      ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
      (await load('@nx/js/ready-signal')).emitReadySignal(app.getHttpServer());
    } catch {
      // @nx/js isn't installed
    }
  }
  Logger.log(
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`,
  );
}

// Lỗi khởi động → log → thoát mã 1 ← để Nx/Docker biết app hỏng (Docker sẽ restart), không treo im lặng.
bootstrap().catch((err: unknown) => {
  Logger.error(err instanceof Error ? err.stack : String(err), 'Bootstrap');
  process.exit(1);
});
