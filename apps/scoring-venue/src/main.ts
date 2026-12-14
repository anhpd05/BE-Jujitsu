import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ServiceExceptionFilter } from '@org/interceptors/service-exception.filter';
import { TimeoutInterceptor } from '@org/interceptors/timeout.interceptor';
import { AppModule } from './app/app.module';
import { API_GLOBAL_PREFIX, SERVICE_NAME } from './common/constants';
import { VenueIoAdapter } from './core/io-adapter';

// Khởi động venue trên laptop sân: dựng app, bật CORS cho FE, bật validation, đặt prefix api/venue, nghe cổng PORT;
// lỗi nào cũng ném ra cho .catch xử lý. Không có Swagger: FE gọi thẳng laptop, không qua gateway.
async function bootstrap() {
  // abortOnError: false — mặc định Nest tự log rồi thoát khi dựng module lỗi, nên .catch bên dưới
  // không chạy. Tắt đi để env sai, Redis không lên, file gói ngày hỏng, cổng bị chiếm đều về cùng một chỗ.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
  });

  // Đóng kết nối Redis khi tắt app. Trên Windows chỉ Ctrl+C (SIGINT) hoạt động, SIGTERM thì không.
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  // FE (tab bàn, giám định, display) chạy ở origin khác venue nên trình duyệt cần CORS; chỉ mở cho các origin trong
  // CORS_ORIGIN.
  const corsOrigins = config.getOrThrow<string[]>('CORS_ORIGIN');
  app.enableCors({ origin: corsOrigins });
  // Socket.IO (gateway MatchesGateway) dùng chung cổng HTTP, cùng danh sách origin.
  app.useWebSocketAdapter(new VenueIoAdapter(app, corsOrigins));

  // Không có ValidationPipe thì client gửi được cả trường không có trong DTO.
  // Mọi lỗi về một dạng IErrorBody (có code, requestId, service) và request quá 15 giây thì trả 408.
  app.useGlobalFilters(new ServiceExceptionFilter(SERVICE_NAME));
  app.useGlobalInterceptors(new TimeoutInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // chỉ giữ trường có trong DTO
      forbidNonWhitelisted: true, // có trường lạ thì trả 400
      // Nest 11 mặc định tắt cờ này; bật để body không khớp DTO nào bị từ chối.
      forbidUnknownValues: true,
      transform: true,
      validationError: { target: false, value: false }, // không trả lại giá trị đã gửi
    }),
  );

  app.setGlobalPrefix(API_GLOBAL_PREFIX);
  const port = config.getOrThrow<number>('PORT');
  // Mặc định 127.0.0.1 (chỉ laptop); chấm qua LAN thì đặt HOST=0.0.0.0 trong .env.
  await app.listen(port, config.getOrThrow<string>('HOST'));

  // Báo cho Nx biết server đã sẵn sàng khi chạy `nx serve` (code do generator của Nx sinh).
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
    `Application is running on: http://localhost:${port}/${API_GLOBAL_PREFIX}`,
  );
}

// Lỗi khởi động: log rồi thoát mã 1 để Nx biết app hỏng, không treo im lặng.
bootstrap().catch((err: unknown) => {
  Logger.error(err instanceof Error ? err.stack : String(err), 'Bootstrap');
  process.exit(1);
});
