import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { setupSwagger } from '@org/configuration/swagger';
import { ServiceExceptionFilter } from '@org/interceptors/service-exception.filter';
import { TimeoutInterceptor } from '@org/interceptors/timeout.interceptor';
import { API_PREFIX } from '@org/guards/auth.model';
import cookieParser from 'cookie-parser';
import { AppModule } from './app/app.module';

// Khởi động server: dựng app, bật validation và cookie, rồi nghe cổng PORT; lỗi nào cũng ném ra cho .catch xử lý.
async function bootstrap() {
  // abortOnError: false — mặc định Nest tự log rồi thoát khi dựng module lỗi, nên .catch bên dưới
  // không chạy. Tắt đi để env sai, DB không lên, cổng bị chiếm đều về cùng một chỗ.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
  });

  // Đóng DB, Redis khi tắt app. Trên Windows chỉ Ctrl+C (SIGINT) hoạt động, SIGTERM thì không.
  app.enableShutdownHooks();

  // Khóa đăng nhập theo email + IP cần IP thật của người dùng (@Ip() = req.ip). Express bỏ đúng TRUST_PROXY_HOPS IP
  // của proxy mình ở cuối X-Forwarded-For; không đặt `true` vì khi đó IP client tự ghi ở đầu danh sách được tin.
  const config = app.get(ConfigService);
  app.set('trust proxy', config.getOrThrow<number>('TRUST_PROXY_HOPS'));

  app.use(cookieParser()); // refresh token của admin CMS nằm trong cookie HttpOnly
  // Không có ValidationPipe thì client gửi được cả status, password_hash... (R2).
  // Mọi lỗi về một dạng IErrorBody (có code, requestId, service) và request quá 15 giây thì trả 408.
  app.useGlobalFilters(new ServiceExceptionFilter('identity'));
  app.useGlobalInterceptors(new TimeoutInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // chỉ giữ trường có trong DTO
      forbidNonWhitelisted: true, // có trường lạ thì trả 400
      // Nest 11 mặc định tắt cờ này; bật để body không khớp DTO nào bị từ chối.
      forbidUnknownValues: true,
      transform: true,
      validationError: { target: false, value: false }, // không trả lại giá trị đã gửi (có thể là mật khẩu)
    }),
  );

  // Guard bỏ đúng tiền tố này khi so quyền (toPermissionPath), nên dùng chung một hằng.
  app.setGlobalPrefix(API_PREFIX);
  setupSwagger(app, 'identity');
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
    `🚀 Application is running on: http://localhost:${port}/${API_PREFIX}`,
  );
}

// Lỗi khởi động: log rồi thoát mã 1 để Nx/Docker biết app hỏng, không treo im lặng.
bootstrap().catch((err: unknown) => {
  Logger.error(err instanceof Error ? err.stack : String(err), 'Bootstrap');
  process.exit(1);
});
