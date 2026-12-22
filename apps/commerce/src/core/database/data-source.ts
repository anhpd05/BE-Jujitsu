// Danh sách entity và migration của commerce, dùng chung cho cli.ts (migrate), TypeORM CLI (migration-generate).
// Thêm migration mới: thêm class vào cuối COMMERCE_MIGRATIONS.
import 'reflect-metadata';
import { buildTypeOrmOptions } from '@org/configuration/typeorm.options';
import { DataSource } from 'typeorm';
import { ShopOrderItem } from '../../features/orders/entities/shop-order-item.entity';
import { ShopOrder } from '../../features/orders/entities/shop-order.entity';
import { Payment } from '../../features/payments/entities/payment.entity';
import { PaymentIpnLog } from '../../features/payments/entities/payment-ipn-log.entity';
import { ProductVariant } from '../../features/products/entities/product-variant.entity';
import { Product } from '../../features/products/entities/product.entity';
import { TicketOrder } from '../../features/tickets/entities/ticket-order.entity';
import { TicketSession } from '../../features/tickets/entities/ticket-session.entity';
import { TicketZone } from '../../features/tickets/entities/ticket-zone.entity';
import { Ticket } from '../../features/tickets/entities/ticket.entity';
import { InitShop1796720083980 } from './1796720083980-InitShop';
import { VariantNameUniquePerProduct1796720100000 } from './1796720100000-VariantNameUniquePerProduct';
import { MoveCartToRedis1796800000000 } from './1796800000000-MoveCartToRedis';
import { AddPaymentIpnLogs1796745844665 } from './1796745844665-AddPaymentIpnLogs';
import { AddTickets1797953542089 } from './1797953542089-AddTickets';

export const COMMERCE_ENTITIES = [
  Product,
  ProductVariant,
  ShopOrder,
  ShopOrderItem,
  Payment,
  PaymentIpnLog,
  TicketSession,
  TicketZone,
  TicketOrder,
  Ticket,
];

// Theo thứ tự chạy; khai tường minh, không dùng glob vì webpack gộp code vào một file.
export const COMMERCE_MIGRATIONS = [
  InitShop1796720083980,
  VariantNameUniquePerProduct1796720100000,
  MoveCartToRedis1796800000000,
  AddPaymentIpnLogs1796745844665,
  AddTickets1797953542089,
];

// Tạo DataSource (kết nối TypeORM) tới `databaseUrl`, chỉ nạp entity và migration của commerce.
export function createCommerceDataSource(databaseUrl: string): DataSource {
  return new DataSource(
    buildTypeOrmOptions(databaseUrl, {
      entities: COMMERCE_ENTITIES,
      migrations: COMMERCE_MIGRATIONS,
    }),
  );
}

// TypeORM CLI (npx nx run commerce:migration-generate) đọc export default này; DATABASE_URL do Nx nạp từ apps/commerce/.env.
export default createCommerceDataSource(process.env.DATABASE_URL ?? '');
