// Đường truyền RabbitMQ + TCP dùng chung: CÁCH gửi nhận, không chứa nghiệp vụ.
// - RabbitMQ: quorum queue + queue tin lỗi .dlq, xác nhận tin (ack/nack) theo rules/ha-tang-docker.md.
// - TCP: đổi lỗi thành { code, status } cho bên gọi; kiểm payload.
// Nội dung tin (tên lệnh, khuôn dữ liệu) ở scoring-competition.contract.ts.
import {
  type ArgumentsHost,
  Catch,
  HttpException,
  Logger,
  type RpcExceptionFilter,
  ValidationPipe,
} from '@nestjs/common';
import {
  BaseRpcExceptionFilter,
  type RmqContext,
  RpcException,
  ServerRMQ,
} from '@nestjs/microservices';
import type { Channel, ConsumeMessage } from 'amqplib';
import { type Observable, throwError } from 'rxjs';
import type { IRpcError } from './scoring-competition.contract';

// Tham số khai queue chính theo rules/ha-tang-docker.md.
export const quorumQueueOptions = (queue: string) => ({
  durable: true, // queue còn sau khi RabbitMQ khởi động lại
  arguments: {
    'x-queue-type': 'quorum', // quorum queue: tin được chép sang các node, không mất khi một node chết
    'x-delivery-limit': 3, // tin bị trả lại (reject requeue) quá 3 lần thì RabbitMQ thôi giao, chuyển sang DLQ
    // Tin chết (nack không requeue, quá delivery-limit) đi qua exchange mặc định '' với routing key là tên queue
    // tin lỗi, nên rơi đúng vào `<queue>.dlq`. Ví dụ queue competition.match-finished → competition.match-finished.dlq.
    'x-dead-letter-exchange': '',
    'x-dead-letter-routing-key': `${queue}.dlq`,
  },
});

// ServerRMQ của Nest có thêm bước khai queue tin lỗi `<queue>.dlq`.
export class QuorumRmqServer extends ServerRMQ {
  // Nest gọi hàm này mỗi lần mở (hoặc nối lại) channel; chạy lại nhiều lần vẫn an toàn vì assertQueue không tạo trùng.
  override async setupChannel(
    channel: Channel,
    callback: (error?: unknown) => void,
  ) {
    try {
      // Bước 1: khai queue tin lỗi trước. Nest không tự khai queue này, thiếu nó thì tin chết bị RabbitMQ bỏ mất.
      await channel.assertQueue(`${this.queue}.dlq`, {
        durable: true,
        arguments: { 'x-queue-type': 'quorum' },
      });
      // Bước 2: để Nest làm phần còn lại: khai queue chính, đặt prefetch, bắt đầu nhận tin.
      await super.setupChannel(channel, callback);
    } catch (error) {
      // Bước 3: khai lỗi (ví dụ queue đã có với tham số khác → PRECONDITION_FAILED). Báo qua callback để
      // startAllMicroservices() trong main.ts nhận lỗi và app dừng kèm lỗi rõ ràng, thay vì treo không nhận tin.
      callback(error);
      throw error;
    }
  }
}

// Kiểm `value` đúng là tin amqplib (có content, fields, properties) trước khi ack/nack.
export function isConsumeMessage(value: unknown): value is ConsumeMessage {
  // getMessage() của RmqContext trả kiểu Record<string, any>; kiểm từng trường để TypeScript biết đây là
  // ConsumeMessage mà không phải ép kiểu `as`.
  return (
    typeof value === 'object' &&
    value !== null &&
    'content' in value &&
    'fields' in value &&
    'properties' in value
  );
}

// Lỗi nghiệp vụ hay lỗi hạ tầng: true thì tin vào DLQ ngay, false thì trả lại queue để thử lại.
export const isBusinessError = (error: unknown): boolean =>
  // Lỗi 4xx do service ném (NotFoundException 404, ConflictException 409…): dữ liệu sai, thử lại vẫn sai.
  // Còn lại (DB rớt, timeout, lỗi lạ) có thể tự hết nên cho thử lại.
  error instanceof HttpException && error.getStatus() < 500;

// Lưới an toàn cho consumer RabbitMQ: bắt lỗi ném ra trước khi vào handler (pipe chặn tin sai khuôn) và đưa tin vào DLQ.
@Catch() // không truyền loại lỗi: bắt mọi lỗi lọt ra khỏi handler
export class RmqSettleFilter implements RpcExceptionFilter {
  private readonly logger = new Logger(RmqSettleFilter.name);

  catch(exception: unknown, host: ArgumentsHost): Observable<never> {
    // Bước 1: lấy channel và tin gốc từ context RabbitMQ của tin đang xử lý.
    const context = host.switchToRpc().getContext<RmqContext>();
    const channel: Channel = context.getChannelRef();
    const message = context.getMessage();
    // Bước 2: ghi log lý do. Lỗi từ pipe là RpcException → in { code, fields }, ví dụ
    // {"code":"VALIDATION_FAILED","fields":["winCorner"]}; không in nội dung tin.
    const reason =
      exception instanceof RpcException
        ? JSON.stringify(exception.getError())
        : String(exception);
    this.logger.warn(`Tin bị từ chối trước khi xử lý, chuyển DLQ: ${reason}`);
    // Bước 3: nack không requeue → tin vào DLQ. Handler không chạy nên không ai ack/nack; bỏ qua bước này thì tin treo
    // và (prefetch 1) chặn mọi tin phía sau. Channel vừa đứt thì nack ném lỗi: chỉ log.
    try {
      if (isConsumeMessage(message)) channel.nack(message, false, false);
    } catch (error) {
      this.logger.error(`Không nack được tin lỗi: ${String(error)}`);
    }
    // Bước 4: trả lỗi lại cho Nest như filter mặc định (tin sự kiện không có bên nào chờ câu trả lời).
    return throwError(() => exception);
  }
}

// Đổi lỗi của handler TCP thành { code, status } để bên gọi (scoring) biết lý do bị từ chối.
@Catch() // không truyền loại lỗi: bắt mọi lỗi lọt ra khỏi handler
export class RpcErrorCodeFilter extends BaseRpcExceptionFilter {
  private readonly logger = new Logger(RpcErrorCodeFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): Observable<unknown> {
    // Bước 1: RpcException (từ pipe) đã có sẵn { code, fields } → để Nest gửi nguyên cho bên gọi.
    if (exception instanceof RpcException) return super.catch(exception, host);
    // Bước 2: HttpException do service ném. Mặc định Nest đổi thành "Internal server error" và mất mã lỗi, nên tự dựng
    // { code, status }: ConflictException('MATCH_IS_BYE') → { code: 'MATCH_IS_BYE', status: 409 }.
    if (exception instanceof HttpException) {
      const response = exception.getResponse();
      const message =
        typeof response === 'object' && 'message' in response
          ? response.message
          : response;
      const error: IRpcError = {
        // message là mảng khi lỗi validation kiểu HTTP (nhiều câu báo) → gom thành VALIDATION_FAILED.
        code: typeof message === 'string' ? message : 'VALIDATION_FAILED',
        status: exception.getStatus(),
      };
      return throwError(() => error);
    }
    // Bước 3: lỗi lạ (bug, DB rớt): log đủ để sửa, bên gọi chỉ nhận INTERNAL_ERROR, không lộ chi tiết bên trong.
    this.logger.error(exception);
    const error: IRpcError = { code: 'INTERNAL_ERROR' };
    return throwError(() => error);
  }
}

// Tạo ValidationPipe cho payload TCP/RabbitMQ; payload sai thì ném RpcException { code: 'VALIDATION_FAILED', fields }.
// Pipe toàn cục của HTTP (main.ts) không áp cho microservice nên controller TCP/consumer phải tự gắn pipe này.
export const createRpcValidationPipe = () =>
  new ValidationPipe({
    whitelist: true, // chỉ giữ trường có khai trong DTO
    forbidNonWhitelisted: true, // có trường lạ (vd. scoring gửi thêm `score`) thì báo lỗi thay vì lặng lẽ bỏ
    forbidUnknownValues: true, // object không có luật kiểm nào (không thuộc class DTO có decorator) thì báo lỗi, không cho qua
    // Dựng object của class DTO từ dữ liệu thô để decorator kiểm được. Không tự đổi kiểu: "52" vẫn là chuỗi và bị
    // @IsInt() từ chối.
    transform: true,
    validationError: { target: false, value: false }, // lỗi không kèm object và giá trị đã gửi (không lộ dữ liệu)
    // Gom lỗi thành một khuôn cho bên gọi: tên các trường sai, ví dụ { code: 'VALIDATION_FAILED', fields: ['matchId'] }.
    exceptionFactory: (errors) =>
      new RpcException({
        code: 'VALIDATION_FAILED',
        fields: errors.map((error) => error.property),
      }),
  });
