import { Controller, UseFilters, UsePipes } from '@nestjs/common';
import { MessagePattern, Payload, Transport } from '@nestjs/microservices';
import {
  createRpcValidationPipe,
  RpcErrorCodeFilter,
} from '@org/messaging/rabbitmq-tcp.transport';
import {
  DAY_PACKAGE_GET,
  type IMatchPublicCheckReply,
  MATCH_PUBLIC_CHECK,
} from '@org/messaging/scoring-competition.contract';
import { DayPackageQueryDto } from './dto/day-package-query.dto';
import { MatchPublicCheckDto } from './dto/match-public-check.dto';
import { SchedulesService } from './schedules.service';

// Lịch thi đấu cho scoring, gọi qua TCP cổng 4002: gói dữ liệu một ngày (sáng ngày thi đấu laptop sân lấy sàn và hàng
// chờ) và câu hỏi "trận này khán giả có được xem không" (scoring hỏi trước khi đưa điểm ra app).
// Không có guard đăng nhập: chỉ service nội bộ gọi được (máy dev chỉ nghe 127.0.0.1, Docker không mở cổng ra ngoài).
// Lỗi trả về dạng { code, status }, ví dụ { code: 'DAY_NOT_PUBLISHED', status: 409 }.
@Controller()
@UsePipes(createRpcValidationPipe())
@UseFilters(new RpcErrorCodeFilter())
export class SchedulesTcpController {
  constructor(private readonly schedules: SchedulesService) {}

  // Ghi Transport.TCP để handler chỉ nghe ở cổng TCP. Bỏ đi thì Nest đăng ký luôn sang RabbitMQ.
  @MessagePattern(DAY_PACKAGE_GET, Transport.TCP)
  getDayPackage(@Payload() dto: DayPackageQueryDto) {
    return this.schedules.getDayPackage(dto.eventId, dto.day);
  }

  @MessagePattern(MATCH_PUBLIC_CHECK, Transport.TCP)
  async checkMatchPublic(
    @Payload() dto: MatchPublicCheckDto,
  ): Promise<IMatchPublicCheckReply> {
    return { isPublic: await this.schedules.isMatchPublic(dto.matchId) };
  }
}
