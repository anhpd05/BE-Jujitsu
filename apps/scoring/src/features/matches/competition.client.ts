import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ClientProxy, RmqRecordBuilder } from '@nestjs/microservices';
import {
  DAY_PACKAGE_GET,
  MATCH_ABORT,
  MATCH_FINISHED,
  MATCH_START,
} from '@org/messaging/scoring-competition.contract';
import type {
  IDayPackage,
  IDayPackageRequest,
  IMatchFinishedEvent,
  IMatchOpeningReply,
  IMatchOpeningRequest,
} from '@org/messaging/scoring-competition.contract';
import { lastValueFrom, timeout, TimeoutError } from 'rxjs';
import {
  COMPETITION_RMQ,
  COMPETITION_TCP,
  E1_CONFIRM_TIMEOUT_MS,
  S1_TIMEOUT_MS,
} from '../../common/constants';

// Cổng gọi sang competition: S1 (TCP, hỏi đáp) và E1 (RabbitMQ, phát kết quả trận).
@Injectable()
export class CompetitionClient {
  private readonly logger = new Logger(CompetitionClient.name);

  constructor(
    @Inject(COMPETITION_TCP) private readonly tcp: ClientProxy,
    @Inject(COMPETITION_RMQ) private readonly rmq: ClientProxy,
  ) {}

  // S1 mở trận: competition chuyển trận sang FIGHTING theo openId.
  start(request: IMatchOpeningRequest) {
    return this.call<IMatchOpeningReply>(MATCH_START, request);
  }

  // S1 hủy mở trận.
  abort(request: IMatchOpeningRequest) {
    return this.call<IMatchOpeningReply>(MATCH_ABORT, request);
  }

  // S1 lấy gói ngày thi đấu cho laptop sân.
  dayPackage(request: IDayPackageRequest) {
    return this.call<IDayPackage>(DAY_PACKAGE_GET, request);
  }

  // E1: chỉ xong khi RabbitMQ đã xác nhận nhận tin. Lỗi nào cũng thành 503 để sân gửi lại.
  // Hai lớp giờ: timeout của tin (5 giây từ lúc tin vào hàng gửi) và timeout() bọc cả lần gửi, vì lần nối đầu tiên
  // (mở channel, khai queue) chạy TRƯỚC khi tin vào hàng nên timeout của tin chưa tính tới. Hết giờ không hủy được tin
  // đã vào broker: sân gửi lại, competition bỏ qua tin trùng đúng kết quả.
  async matchFinished(event: IMatchFinishedEvent): Promise<void> {
    // Phải có .build(), thiếu thì body bị bọc sai và competition đẩy tin vào DLQ.
    // `timeout` do amqp-connection-manager đọc lúc gửi, nhưng kiểu RmqRecordOptions của Nest chưa khai báo nó, nên
    // đặt options vào biến riêng (không phải object literal) để qua được kiểm tra kiểu mà không cần ép kiểu.
    const options = { persistent: true, timeout: E1_CONFIRM_TIMEOUT_MS };
    const record = new RmqRecordBuilder(event).setOptions(options).build();
    try {
      await lastValueFrom(
        this.rmq
          .emit(MATCH_FINISHED, record)
          .pipe(timeout(E1_CONFIRM_TIMEOUT_MS)),
      );
    } catch (error) {
      // Không log nguyên lỗi: lỗi nối RabbitMQ chứa URL có mật khẩu.
      this.logger.warn(
        `E1 trận ${event.matchId}: RabbitMQ chưa nhận tin (${describeBrokerError(error)})`,
      );
      throw new ServiceUnavailableException('BROKER_UNAVAILABLE');
    }
  }

  // Gửi một lệnh S1 và chờ tối đa S1_TIMEOUT_MS; lỗi nào cũng đổi sang lỗi HTTP cho sân.
  private call<T>(pattern: string, data: object): Promise<T> {
    return lastValueFrom(
      this.tcp.send<T>(pattern, data).pipe(timeout(S1_TIMEOUT_MS)),
    ).catch((error: unknown) => {
      throw toHttpError(error);
    });
  }
}

// Đổi lỗi S1 sang lỗi HTTP cho sân: 4xx nghiệp vụ giữ nguyên mã; 502 lệch hợp đồng; 504 quá giờ; còn lại 503.
export function toHttpError(error: unknown): HttpException {
  if (error instanceof TimeoutError)
    return new GatewayTimeoutException('COMPETITION_TIMEOUT');
  if (typeof error === 'string')
    return new BadGatewayException('COMPETITION_CONTRACT_MISMATCH');
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    if (error.code === 'VALIDATION_FAILED')
      return new BadGatewayException('COMPETITION_CONTRACT_MISMATCH');
    if (
      'status' in error &&
      typeof error.status === 'number' &&
      error.status < 500
    ) {
      return new HttpException(error.code, error.status);
    }
  }
  return new ServiceUnavailableException('COMPETITION_UNAVAILABLE');
}

// Mô tả lỗi RabbitMQ để ghi log mà không lộ URL có mật khẩu.
export function describeBrokerError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'không nối được RabbitMQ';
}
