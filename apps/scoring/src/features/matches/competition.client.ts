import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy, RmqRecordBuilder } from '@nestjs/microservices';
import {
  DAY_PACKAGE_GET,
  MATCH_ABORT,
  MATCH_FINISHED,
  MATCH_PUBLIC_CHECK,
  MATCH_START,
} from '@org/messaging/scoring-competition.contract';
import type {
  IDayPackage,
  IDayPackageRequest,
  IMatchFinishedEvent,
  IMatchOpeningReply,
  IMatchOpeningRequest,
  IMatchPublicCheckReply,
  IMatchPublicCheckRequest,
} from '@org/messaging/scoring-competition.contract';
import { lastValueFrom, timeout, TimeoutError } from 'rxjs';
import { CircuitBreaker, CircuitOpenError } from '../../common/circuit-breaker';
import {
  COMPETITION_RMQ,
  COMPETITION_TCP,
  E1_CONFIRM_TIMEOUT_MS,
  S1_BREAKER_OPEN_MS,
  S1_BREAKER_THRESHOLD,
  S1_TIMEOUT_MS,
} from '../../common/constants';

// Cổng gọi sang competition: S1 (TCP, hỏi đáp) và E1 (RabbitMQ, phát kết quả trận).
@Injectable()
export class CompetitionClient {
  private readonly logger = new Logger(CompetitionClient.name);
  private readonly breaker: CircuitBreaker;
  // Breaker riêng cho câu hỏi của khán giả: khán giả đông làm mở mạch thì lệnh của bàn trọng tài vẫn đi được.
  private readonly viewerBreaker: CircuitBreaker;

  constructor(
    @Inject(COMPETITION_TCP) private readonly tcp: ClientProxy,
    @Inject(COMPETITION_RMQ) private readonly rmq: ClientProxy,
    @Optional() config?: ConfigService,
  ) {
    // S1_CIRCUIT_BREAKER=false: ngưỡng vô cực, mạch không bao giờ mở (chỉ để đo so sánh khi thử lỗi).
    const enabled = config?.get<boolean>('S1_CIRCUIT_BREAKER') ?? true;
    const threshold = enabled ? S1_BREAKER_THRESHOLD : Infinity;
    this.breaker = new CircuitBreaker(threshold, S1_BREAKER_OPEN_MS);
    this.viewerBreaker = new CircuitBreaker(threshold, S1_BREAKER_OPEN_MS);
  }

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

  // Trận có được cho khán giả xem không (chỉ đọc).
  matchPublicCheck(request: IMatchPublicCheckRequest) {
    return this.call<IMatchPublicCheckReply>(
      MATCH_PUBLIC_CHECK,
      request,
      this.viewerBreaker,
    );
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
        // lastValueFrom để chờ RabbitMQ xác nhận tin, timeout() bọc cả lần gửi.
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

  // Gửi một lệnh S1 qua circuit breaker, chờ tối đa S1_TIMEOUT_MS; lỗi nào cũng đổi sang lỗi HTTP cho sân.
  // Mạch mở → 503 COMPETITION_CIRCUIT_OPEN ngay, không gọi competition; sân gửi lại như mọi 503 khác.
  private async call<T>(
    pattern: string,
    data: object,
    breaker = this.breaker,
  ): Promise<T> {
    const wasOpen = breaker.isOpen();
    try {
      return await breaker.run(
        () =>
          lastValueFrom(
            this.tcp.send<T>(pattern, data).pipe(timeout(S1_TIMEOUT_MS)), //
          ).catch((error: unknown) => {
            throw toHttpError(error);
          }),
        isOutage,
      );
    } catch (error) {
      if (error instanceof CircuitOpenError)
        throw new ServiceUnavailableException('COMPETITION_CIRCUIT_OPEN');
      if (!wasOpen && breaker.isOpen())
        this.logger.warn(
          `S1 ${pattern}: competition lỗi ${S1_BREAKER_THRESHOLD} lần liên tiếp, mở mạch ${S1_BREAKER_OPEN_MS / 1000} giây`,
        );
      throw error;
    }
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

// Lỗi tính cho circuit breaker: competition sập (503) hoặc chậm (504). 4xx nghiệp vụ, 502 lệch hợp đồng không tính.
export const isOutage = (error: unknown): boolean =>
  error instanceof HttpException &&
  [HttpStatus.SERVICE_UNAVAILABLE, HttpStatus.GATEWAY_TIMEOUT].includes(
    error.getStatus(),
  );

// Mô tả lỗi RabbitMQ để ghi log mà không lộ URL có mật khẩu.
export function describeBrokerError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'không nối được RabbitMQ';
}
