import { Controller, UseFilters, UsePipes } from '@nestjs/common';
import { MessagePattern, Payload, Transport } from '@nestjs/microservices';
import {
  createRpcValidationPipe,
  RpcErrorCodeFilter,
} from '@org/messaging/rabbitmq-tcp.transport';
import {
  MATCH_ABORT,
  MATCH_START,
} from '@org/messaging/scoring-competition.contract';
import { MatchOpeningDto } from './dto/match-opening.dto';
import { MatchesService } from './matches.service';

// Lệnh bắt đầu / hủy bắt đầu trận do scoring gọi qua TCP cổng 4002 (S1).
// Không có guard đăng nhập: chỉ service nội bộ gọi được (máy dev chỉ nghe 127.0.0.1, Docker không mở cổng ra ngoài).
// Lỗi trả về dạng { code, status }, ví dụ { code: 'MATCH_IS_BYE', status: 409 }, để scoring biết lý do bị từ chối.
@Controller()
@UsePipes(createRpcValidationPipe())
@UseFilters(new RpcErrorCodeFilter())
export class MatchesTcpController {
  constructor(private readonly matches: MatchesService) {}

  // Ghi Transport.TCP để handler chỉ nghe ở cổng TCP. Bỏ đi thì Nest đăng ký luôn sang RabbitMQ.
  @MessagePattern(MATCH_START, Transport.TCP)
  start(@Payload() dto: MatchOpeningDto) {
    return this.matches.startFromScoring(dto);
  }

  @MessagePattern(MATCH_ABORT, Transport.TCP)
  abort(@Payload() dto: MatchOpeningDto) {
    return this.matches.abortFromScoring(dto);
  }
}
