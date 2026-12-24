import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { setupSwagger } from '@org/configuration/swagger';
import { ServiceExceptionFilter } from '@org/interceptors/service-exception.filter';
import { TimeoutInterceptor } from '@org/interceptors/timeout.interceptor';
import { AppModule } from './app/app.module';
import { API_GLOBAL_PREFIX, SERVICE_NAME } from './common/constants';

// Khởi động server: dựng app, bật validation, đặt prefix api/scoring, mở Swagger, nghe cổng PORT; lỗi nào cũng ném ra
// cho .catch xử lý. Scoring chỉ là bên gọi (S1 qua TCP, E1 qua RabbitMQ) nên không nghe microservice nào.
async function bootstrap() {
  // abortOnError: false — mặc định Nest tự log rồi thoát khi dựng module lỗi, nên .catch bên dưới
  // không chạy. Tắt đi để env sai, DB không lên, cổng bị chiếm đều về cùng một chỗ.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
  });

  // Đóng kết nối DB khi tắt app. Trên Windows chỉ Ctrl+C (SIGINT) hoạt động, SIGTERM thì không.
  app.enableShutdownHooks();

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

  // Socket.IO cho khán giả (scores.gateway.ts), chung cổng HTTP. Filter, interceptor, pipe toàn cục ở trên viết cho HTTP
  // và Nest không áp vào kênh socket: ScoresGateway tự kiểm lệnh và tự bắt lỗi.
  app.useWebSocketAdapter(new IoAdapter(app));

  app.setGlobalPrefix(API_GLOBAL_PREFIX);
  setupSwagger(app, SERVICE_NAME);
  const config = app.get(ConfigService);
  const port = config.getOrThrow<number>('PORT');
  await app.listen(port);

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

// Lỗi khởi động: log rồi thoát mã 1 để Nx/Docker biết app hỏng, không treo im lặng.
bootstrap().catch((err: unknown) => {
  Logger.error(err instanceof Error ? err.stack : String(err), 'Bootstrap');
  process.exit(1);
});
