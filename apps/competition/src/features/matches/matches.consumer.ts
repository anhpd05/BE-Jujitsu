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

// Nghe queue competition.match-finished (E1): nhận tin "trận đã xong" từ scoring, ghi kết quả rồi báo RabbitMQ xử lý tin
// thế nào. Tin sai khuôn bị pipe chặn trước khi vào handler, RmqSettleFilter đưa vào DLQ.
@Controller()
@UsePipes(createRpcValidationPipe()) // chặn tin sai khuôn trước khi vào handler, trả lỗi VALIDATION_FAILED cho RabbitMQ
@UseFilters(new RmqSettleFilter()) // lưới an toàn: lỗi ném ra trước thân handler (pipe validation) thì Nest không ack/nack, tin treo mãi; filter này log lý do
export class MatchesConsumer {
  private readonly logger = new Logger(MatchesConsumer.name);

  constructor(private readonly matches: MatchesService) {}

  // Xử lý một tin E1, luôn báo RabbitMQ đúng một lần (ack, nack hoặc reject). Ghi Transport.RMQ để handler chỉ nghe
  // queue, không đăng ký sang cổng TCP.
  @EventPattern(MATCH_FINISHED, Transport.RMQ)
  async onMatchFinished(
    @Payload() dto: MatchFinishedDto,
    @Ctx() context: RmqContext,
  ): Promise<void> {
    // Bước 1: lấy channel và tin gốc.
    const channel: Channel = context.getChannelRef(); // đường dây tới RabbitMQ để báo ack/nack/reject
    const message = context.getMessage(); // tin gốc RabbitMQ giao tới
    if (!isConsumeMessage(message)) return;
    // Bước 2: ghi kết quả. Ghi xong hoặc tin trùng → ack; lỗi nghiệp vụ (4xx: trận không có, chưa công bố, BYE…) → DLQ
    // ngay vì thử lại vẫn lỗi; lỗi hạ tầng (DB rớt…) → trả lại queue để thử lại.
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
    // Bước 3: báo RabbitMQ. Channel vừa đứt thì lệnh báo ném lỗi: chỉ log để không sập tiến trình; tin chưa xác nhận
    // sẽ được RabbitMQ giao lại khi nối lại.
    try {
      if (settle === 'ack')
        channel.ack(message); // xác nhận tin đã xử lý xong, rời queue
      else if (settle === 'dead-letter')
        channel.nack(message, false, false); // lỗi nghiệp vụ → không trả lại queue, tin vào DLQ
      else channel.reject(message, true); // lỗi hạ tầng → trả lại queue để thử lại; quá 3 lần thì RabbitMQ tự chuyển vào DLQ
    } catch (error) {
      this.logger.error(
        `E1 trận ${dto.matchId}: không xác nhận được tin (${settle}): ${String(error)}`,
      );
    }
  }
}
