import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AccessTokenVerifier } from '@org/guards/auth.guard';
import { API_PREFIX } from '@org/guards/auth.model';
import {
  createRequestLogger,
  REQUEST_ID_HEADER,
} from '@org/middlewares/request-logger';
import { AppModule } from './app/app.module';
import {
  CORS_PREFLIGHT_MAX_AGE_SECONDS,
  GATEWAY_SERVICE_NAME,
  HEALTH_PATH,
  PROXY_TIMEOUT_MS,
} from './common/constants';
import { GatewayExceptionFilter } from './common/gateway-exception.filter';
import { createAccessTokenCheck } from './features/proxy/access-token-check';
import {
  createServiceProxy,
  removeClientIdentityHeaders,
} from './features/proxy/proxy';
import { ScoreSocketProxy } from './features/proxy/score-socket.proxy';
import { SERVICE_ROUTES } from './features/proxy/services';

// Khởi động gateway: gắn log, CORS, kiểm JWT, proxy tới các service, mở /api/health và /api/docs, rồi nghe cổng PORT.
async function bootstrap() {
  // bodyParser: false ← gateway không đọc body; Nest đọc trước thì proxy không còn body để chuyển, POST bị treo.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
    bodyParser: false,
  });
  app.enableShutdownHooks();
  const config = app.get(ConfigService);

  // Số proxy của mình đứng trước (Traefik). Express bỏ đúng chừng đó IP ở cuối X-Forwarded-For để ra IP người dùng;
  // không đặt `true` vì khi đó IP đầu danh sách (client tự ghi được) bị coi là IP thật.
  app.set('trust proxy', config.getOrThrow<number>('TRUST_PROXY_HOPS'));
  app.disable('x-powered-by'); // Express không gửi header X-Powered-By: Express, tránh lộ thông tin cho hacker.

  // Các bước gắn bằng app.use chạy theo đúng thứ tự gọi, và chạy trước router của Nest:
  // mã request + log → CORS → kiểm JWT → xóa x-user-* → proxy /api/<service>/** → còn lại vào route của gateway.
  // Có Authorization sai thì 401 ở mọi path (kể cả /api/health); healthcheck Docker không gửi header này.
  app.use(
    createRequestLogger({
      acceptIncomingRequestId: false, // client tự đặt được header, nên gateway luôn sinh mã mới
      quietPaths: [HEALTH_PATH],
      appName: GATEWAY_SERVICE_NAME,
    }),
  );
  // enableCors gắn middleware cors ngay lúc gọi; preflight OPTIONS được trả 204 tại đây, không tới service.
  app.enableCors({
    origin: config.getOrThrow<string[]>('CORS_ORIGINS'),
    // Cho trình duyệt gửi kèm cookie (refresh token của admin CMS). FE phải bật axios `withCredentials: true`
    // hoặc fetch `credentials: 'include'`, không thì cookie không được gửi.
    credentials: true,
    exposedHeaders: [REQUEST_ID_HEADER], // cho JS của FE đọc mã request để báo lỗi
    maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
  });
  app.use(createAccessTokenCheck(app.get(AccessTokenVerifier)));
  app.use(removeClientIdentityHeaders);
  for (const route of SERVICE_ROUTES) {
    app.use(
      createServiceProxy(
        route,
        config.getOrThrow<string>(route.urlEnv),
        PROXY_TIMEOUT_MS,
      ),
    );
  }

  // WebSocket không qua các bước app.use ở trên: Node bắn sự kiện riêng, chỉ đường điểm trực tiếp được đi tiếp.
  app.getHttpServer().on('upgrade', app.get(ScoreSocketProxy).handleUpgrade);

  app.useGlobalFilters(new GatewayExceptionFilter());
  app.setGlobalPrefix(API_PREFIX);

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
        url: `/${API_PREFIX}/${r.name}/docs-json`,
      })),
      tryItOutEnabled: true, // mở API là điền và Execute được ngay, không phải bấm "Try it out"
      persistAuthorization: true, // giữ token đã dán ở nút Authorize khi tải lại trang
    },
  });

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
