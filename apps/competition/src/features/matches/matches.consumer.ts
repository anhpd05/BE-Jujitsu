import { Controller, Logger, UseFilters, UsePipes } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  Payload,
  type RmqContext,
  Transport,
} from '@nestjs/microservices';
import {
  createRpcValidationPipe,
  isBusinessError,
  isConsumeMessage,
  RmqSettleFilter,
} from '@org/messaging/rabbitmq-tcp.transport';
import { MATCH_FINISHED } from '@org/messaging/scoring-competition.contract';
import type { Channel } from 'amqplib';
import { MatchFinishedDto } from './dto/match-finished.dto';
import { MatchesService } from './matches.service';

// Nhận tin "trận đã xong" từ scoring qua RabbitMQ (E1, queue competition.match-finished). Tự xác nhận tin sau khi xử lý:
// - ghi xong (hoặc tin trùng, bỏ qua) → ack, tin rời queue;
// - lỗi nghiệp vụ (trận không có, chưa có trong lịch công bố, BYE…) → nack không trả lại, tin vào DLQ ngay vì thử lại
//   cũng lỗi y như cũ;
// - lỗi hạ tầng (DB rớt…) → reject trả lại queue để thử lại; quá 3 lần thì RabbitMQ tự chuyển vào DLQ.
// Tin sai khuôn bị pipe chặn trước khi vào handler: RmqSettleFilter nack vào DLQ.
@Controller()
@UsePipes(createRpcValidationPipe())
@UseFilters(new RmqSettleFilter())
export class MatchesConsumer {
  private readonly logger = new Logger(MatchesConsumer.name);

  constructor(private readonly matches: MatchesService) {}

  // Ghi Transport.RMQ để handler chỉ nghe queue RabbitMQ, không đăng ký sang cổng TCP.
  @EventPattern(MATCH_FINISHED, Transport.RMQ)
  async onMatchFinished(
    @Payload() dto: MatchFinishedDto,
    @Ctx() context: RmqContext,
  ): Promise<void> {
    const channel: Channel = context.getChannelRef();
    const message = context.getMessage();
    if (!isConsumeMessage(message)) return;
    let settle: 'ack' | 'dead-letter' | 'retry' = 'ack';
    try {
      const outcome = await this.matches.applyScoringResult(dto);
      this.logger.log(
        `E1 trận ${dto.matchId}: ${outcome === 'duplicate' ? 'tin trùng, bỏ qua' : 'đã ghi kết quả'}`,
      );
    } catch (error) {
      settle = isBusinessError(error) ? 'dead-letter' : 'retry';
      this.logger.warn(
        `E1 trận ${dto.matchId}: ${settle === 'dead-letter' ? 'lỗi nghiệp vụ, chuyển DLQ' : 'lỗi hạ tầng, trả lại queue'}: ${String(error)}`,
      );
    }
    // ack/nack có thể ném lỗi khi channel vừa đứt: chỉ log, không để lỗi thoát ra làm sập tiến trình. Tin chưa được
    // xác nhận thì RabbitMQ tự giao lại khi nối lại.
    try {
      if (settle === 'ack') channel.ack(message);
      else if (settle === 'dead-letter') channel.nack(message, false, false);
      else channel.reject(message, true);
    } catch (error) {
      this.logger.error(
        `E1 trận ${dto.matchId}: không xác nhận được tin (${settle}): ${String(error)}`,
      );
    }
  }
}
