import { Controller, UseFilters, UsePipes } from '@nestjs/common';
import { MessagePattern, Payload, Transport } from '@nestjs/microservices';
import {
  createRpcValidationPipe,
  RpcErrorCodeFilter,
} from '@org/messaging/rabbitmq-tcp.transport';
import { DAY_PACKAGE_GET } from '@org/messaging/scoring-competition.contract';
import { DayPackageQueryDto } from './dto/day-package-query.dto';
import { SchedulesService } from './schedules.service';

// Gói dữ liệu một ngày thi đấu cho scoring, gọi qua TCP cổng 4002 (sáng ngày thi đấu laptop sân lấy sàn và hàng chờ).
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
}
