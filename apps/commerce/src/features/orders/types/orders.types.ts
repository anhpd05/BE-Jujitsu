import type { IDeliveryInfo, OrderStatus } from '../entities/shop-order.entity';

// Dữ liệu đặt đơn đã đổi sang tên trường của entity.
export interface IOrderCreateInput {
  // Chỉ đặt các biến thể này trong giỏ; không có thì đặt cả giỏ.
  variantIds?: number[];
  deliveryInfo: IDeliveryInfo;
  idempotencyKey: string;
}

// Bộ lọc danh sách đơn của CMS; page và limit đã có giá trị mặc định.
export interface IOrderListFilter {
  page: number;
  limit: number;
  status?: OrderStatus;
  search?: string;
}

// Các bước admin bấm trên CMS (trừ hủy, hoàn tiền có luật riêng).
export const ORDER_PROGRESS_ACTIONS = [
  'approve',
  'ship',
  'deliver',
  'complete',
] as const;
export type OrderProgressAction = (typeof ORDER_PROGRESS_ACTIONS)[number];

// Mỗi bước tiến của đơn: chỉ đi được từ trạng thái `from` sang `to`, và ghi mốc giờ vào cột `stampedAt`.
export const ORDER_PROGRESS_STEPS: Record<
  OrderProgressAction,
  {
    from: OrderStatus;
    to: OrderStatus;
    stampedAt: 'approvedAt' | 'shippedAt' | 'deliveredAt' | 'completedAt';
  }
> = {
  approve: { from: 'PAID', to: 'APPROVED', stampedAt: 'approvedAt' },
  ship: { from: 'APPROVED', to: 'SHIPPING', stampedAt: 'shippedAt' },
  deliver: { from: 'SHIPPING', to: 'DELIVERED', stampedAt: 'deliveredAt' },
  complete: { from: 'DELIVERED', to: 'COMPLETED', stampedAt: 'completedAt' },
};

// Admin hủy được đơn ở các trạng thái này; đơn đã trả tiền thì chuyển sang chờ hoàn tiền thay vì CANCELLED.
export const ADMIN_CANCELLABLE_STATUSES: readonly OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID',
  'APPROVED',
];
