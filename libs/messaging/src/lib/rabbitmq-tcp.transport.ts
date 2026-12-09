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
import { BaseRpcExceptionFilter, type RmqContext, RpcException, ServerRMQ } from '@nestjs/microservices';
import type { Channel, ConsumeMessage } from 'amqplib';
import { type Observable, throwError } from 'rxjs';
import type { IRpcError } from './scoring-competition.contract';

// Tham số queue theo rules/ha-tang-docker.md: quorum, thử lại tối đa 3 lần, tin lỗi vào `<queue>.dlq`.
export const quorumQueueOptions = (queue: string) => ({
  durable: true,
  arguments: {
    'x-queue-type': 'quorum',
    'x-delivery-limit': 3,
    'x-dead-letter-exchange': '',
    'x-dead-letter-routing-key': `${queue}.dlq`,
  },
});

// ServerRMQ của Nest không khai queue tin lỗi: khai `<queue>.dlq` (quorum) trên cùng channel trước khi Nest khai queue
// chính, chạy lại mỗi lần nối lại. Lỗi khai (vd. PRECONDITION_FAILED) báo ra callback để app khởi động lỗi rõ ràng.
export class QuorumRmqServer extends ServerRMQ {
  override async setupChannel(channel: Channel, callback: (error?: unknown) => void) {
    try {
      await channel.assertQueue(`${this.queue}.dlq`, { durable: true, arguments: { 'x-queue-type': 'quorum' } });
      await super.setupChannel(channel, callback);
    } catch (error) {
      callback(error);
      throw error;
    }
  }
}

// getMessage() của RmqContext có kiểu Record<string, any>; kiểm đúng là tin amqplib trước khi ack/nack.
export function isConsumeMessage(value: unknown): value is ConsumeMessage {
  return (
    typeof value === 'object' && value !== null && 'content' in value && 'fields' in value && 'properties' in value
  );
}

// Lỗi nghiệp vụ (4xx: trận không có, BYE, nhánh đã đấu…) thì tin vào DLQ ngay; còn lại là lỗi hạ tầng, cho thử lại.
export const isBusinessError = (error: unknown): boolean =>
  error instanceof HttpException && error.getStatus() < 500;

// Lưới an toàn cho consumer: lỗi ném ra trước thân handler (pipe validation) thì Nest không ack/nack, tin treo mãi;
// filter này log lý do (mã lỗi và tên trường sai, không in nội dung tin) rồi nack không requeue (vào DLQ). Thân handler
// tự ack/nack/reject, không ném lỗi ra ngoài.
@Catch()
export class RmqSettleFilter implements RpcExceptionFilter {
  private readonly logger = new Logger(RmqSettleFilter.name);

  catch(exception: unknown, host: ArgumentsHost): Observable<never> {
    const context = host.switchToRpc().getContext<RmqContext>();
    const channel: Channel = context.getChannelRef();
    const message = context.getMessage();
    const reason = exception instanceof RpcException ? JSON.stringify(exception.getError()) : String(exception);
    this.logger.warn(`Tin bị từ chối trước khi xử lý, chuyển DLQ: ${reason}`);
    try {
      if (isConsumeMessage(message)) channel.nack(message, false, false);
    } catch (error) {
      this.logger.error(`Không nack được tin lỗi: ${String(error)}`);
    }
    return throwError(() => exception);
  }
}

// Lời gọi TCP: Nest đổi HttpException thành "Internal server error" và không log. Filter này trả { code, status }
// (code = message của exception, vd. ConflictException('MATCH_IS_BYE')); RpcException giữ nguyên; lỗi lạ thì log và
// trả INTERNAL_ERROR.
@Catch()
export class RpcErrorCodeFilter extends BaseRpcExceptionFilter {
  private readonly logger = new Logger(RpcErrorCodeFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): Observable<unknown> {
    if (exception instanceof RpcException) return super.catch(exception, host);
    if (exception instanceof HttpException) {
      const response = exception.getResponse();
      const message = typeof response === 'object' && 'message' in response ? response.message : response;
      const error: IRpcError = {
        code: typeof message === 'string' ? message : 'VALIDATION_FAILED',
        status: exception.getStatus(),
      };
      return throwError(() => error);
    }
    this.logger.error(exception);
    const error: IRpcError = { code: 'INTERNAL_ERROR' };
    return throwError(() => error);
  }
}

// ValidationPipe cho payload TCP/RabbitMQ (pipe toàn cục của HTTP không áp cho microservice): sai thì
// RpcException { code: 'VALIDATION_FAILED', fields }.
export const createRpcValidationPipe = () =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new RpcException({ code: 'VALIDATION_FAILED', fields: errors.map((error) => error.property) }),
  });
