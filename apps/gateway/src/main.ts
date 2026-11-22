import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app/app.module';
import { createServiceProxy } from './proxy/proxy';
import { SERVICE_ROUTES } from './proxy/services';

// Khởi động gateway: gắn proxy tới các service, mở /api/health và trang /api/docs, rồi nghe cổng PORT.
async function bootstrap() {
  // bodyParser: false ← gateway không đọc body; Nest đọc trước thì proxy không còn body để chuyển, POST bị treo.
  const app = await NestFactory.create(AppModule, {
    abortOnError: false,
    bodyParser: false,
  });
  app.enableShutdownHooks();

  // Gắn trước khi listen nên chạy trước route của Nest: /api/<service>/** đi thẳng sang service.
  for (const route of SERVICE_ROUTES) app.use(createServiceProxy(route));

  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);

  // Một trang /api/docs cho FE: ô chọn service, mỗi mục tải docs-json của service đó qua proxy ở trên.
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('ViJJ API').build(),
  );
  SwaggerModule.setup('docs', app, document, {
    useGlobalPrefix: true,
    explorer: true,
    customSiteTitle: 'ViJJ API',
    swaggerOptions: {
      urls: SERVICE_ROUTES.map((r) => ({
        name: r.name,
        url: `/api/${r.name}/docs-json`,
      })),
      persistAuthorization: true, // giữ token đã dán ở nút Authorize khi tải lại trang
    },
  });

  const port = process.env.PORT || 3000;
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
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`,
  );
}

// Lỗi khởi động: log rồi thoát mã 1 để Nx/Docker biết app hỏng, không treo im lặng.
bootstrap().catch((err: unknown) => {
  Logger.error(err instanceof Error ? err.stack : String(err), 'Bootstrap');
  process.exit(1);
});
