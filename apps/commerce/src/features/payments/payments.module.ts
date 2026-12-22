import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { SepayEnvironment } from '../../config/env.validation';
import { OrdersModule } from '../orders/orders.module';
import { TicketsModule } from '../tickets/tickets.module';
import { Payment } from './entities/payment.entity';
import { PaymentIpnLog } from './entities/payment-ipn-log.entity';
import { ExpirePendingOrdersJob } from './expire-pending-orders.job';
import {
  MyCheckoutController,
  MyTicketCheckoutController,
  SepayController,
} from './payments.controller';
import { PaymentsService } from './payments.service';
import { SdkSepayGateway, SepayGateway } from './sepay-gateway';

// Thanh toán SePay: form thanh toán, IPN, trang trả về, job hủy đơn hết hạn. Cần OrdersService, TicketOrdersService để đổi trạng
// thái đơn hàng, đơn vé.
@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentIpnLog]),
    OrdersModule,
    TicketsModule,
  ],
  controllers: [
    MyCheckoutController,
    MyTicketCheckoutController,
    SepayController,
  ],
  providers: [
    PaymentsService,
    ExpirePendingOrdersJob,
    {
      provide: SepayGateway,
      inject: [ConfigService],
      // Tạo cổng SePay thật từ env (đã kiểm lúc khởi động).
      useFactory: (config: ConfigService) =>
        new SdkSepayGateway({
          env: config.getOrThrow<SepayEnvironment>('SEPAY_ENV'),
          merchantId: config.getOrThrow<string>('SEPAY_MERCHANT_ID'),
          secretKey: config.getOrThrow<string>('SEPAY_SECRET_KEY'),
        }),
    },
  ],
})
export class PaymentsModule {}
