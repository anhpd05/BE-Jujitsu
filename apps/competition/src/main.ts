/**
 * This is not a production server yet!
 * This is only a minimal backend to get started.
 */

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { setupSwagger } from '@org/configuration/swagger';
import { AppModule } from './app/app.module';

// Khởi động competition: đặt prefix api/competition, mở tài liệu Swagger, rồi nghe cổng PORT.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Prefix có tên service: gateway chuyển nguyên path, quyền admin trong JWT tự mang tên service nên không trùng.
  const globalPrefix = 'api/competition';
  app.setGlobalPrefix(globalPrefix);
  setupSwagger(app, 'competition');
  const port = process.env.PORT || 3002;
  await app.listen(port);
  // Set when Nx waits for this server to be ready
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

bootstrap();
