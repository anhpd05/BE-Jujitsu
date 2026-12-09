import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { type MicroserviceOptions, Transport } from '@nestjs/microservices';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { setupSwagger } from '@org/configuration/swagger';
import { ServiceExceptionFilter } from '@org/interceptors/service-exception.filter';
import { TimeoutInterceptor } from '@org/interceptors/timeout.interceptor';
import {
  QuorumRmqServer,
  quorumQueueOptions,
} from '@org/messaging/rabbitmq-tcp.transport';
import { MATCH_FINISHED_QUEUE } from '@org/messaging/scoring-competition.contract';
import { AppModule } from './app/app.module';
import {
  API_GLOBAL_PREFIX,
  RMQ_MAX_CONNECTION_ATTEMPTS,
  RMQ_PREFETCH_COUNT,
  SERVICE_NAME,
} from './common/constants';

// Khởi động server: dựng app, bật validation, đặt prefix api/competition, mở Swagger, nghe cổng PORT rồi bật TCP (S1) và
// RabbitMQ (E1); lỗi nào cũng ném ra cho .catch xử lý.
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

  app.setGlobalPrefix(API_GLOBAL_PREFIX);
  setupSwagger(app, SERVICE_NAME);
  const config = app.get(ConfigService);
  // S1 + gói ngày qua TCP. Không bật inheritAppConfig: guard đăng nhập, ValidationPipe của HTTP không áp cho lời gọi
  // giữa service; validation và đổi lỗi khai ở từng controller TCP.
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.TCP,
    options: {
      host: config.getOrThrow<string>('TCP_HOST'),
      port: config.getOrThrow<number>('TCP_PORT'),
    },
  });
  // E1 qua RabbitMQ: quorum queue, consumer tự ack/nack (noAck mặc định của Nest là true nên phải ghi false).
  app.connectMicroservice<MicroserviceOptions>({
    strategy: new QuorumRmqServer({
      urls: [config.getOrThrow<string>('RABBITMQ_URL')],
      queue: MATCH_FINISHED_QUEUE, // queue chính, tin lỗi vào `${MATCH_FINISHED_QUEUE}.dlq`
      noAck: false, // consumer tự ack/nack, không để Nest ack tự động
      prefetchCount: RMQ_PREFETCH_COUNT, // 1: xử lý từng tin một theo thứ tự gửi (trận vòng sau không chạy trước trận vòng trước)
      queueOptions: quorumQueueOptions(MATCH_FINISHED_QUEUE),
      maxConnectionAttempts: RMQ_MAX_CONNECTION_ATTEMPTS, // 1 lần: nối hỏng thì ném ra .catch, app thoát; trên VPS Docker tự bật lại (restart: unless-stopped).
    }),
  });
  const port = config.getOrThrow<number>('PORT');
  await app.listen(port);
  // Sau listen để lifecycle hook chạy xong trước khi nhận lệnh, tin nhắn. RabbitMQ không tới được → lỗi → .catch thoát.
  await app.startAllMicroservices();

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
