import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TicketOrder } from './entities/ticket-order.entity';
import { TicketSession } from './entities/ticket-session.entity';
import { TicketZone } from './entities/ticket-zone.entity';
import { Ticket } from './entities/ticket.entity';
import { TicketOrdersService } from './ticket-orders.service';
import { TicketSessionsService } from './ticket-sessions.service';
import {
  AdminTicketOrdersController,
  AdminTicketSessionsController,
  AdminTicketsController,
  MyTicketOrdersController,
  PublicTicketSessionsController,
} from './tickets.controller';

// Bán vé: buổi, khu, đơn vé, soát vé. Export TicketOrdersService để payments ghi đơn đã trả tiền và hủy đơn hết hạn.
@Module({
  imports: [
    TypeOrmModule.forFeature([TicketSession, TicketZone, TicketOrder, Ticket]),
  ],
  controllers: [
    PublicTicketSessionsController,
    MyTicketOrdersController,
    AdminTicketSessionsController,
    AdminTicketOrdersController,
    AdminTicketsController,
  ],
  providers: [TicketSessionsService, TicketOrdersService],
  exports: [TicketOrdersService],
})
export class TicketsModule {}
