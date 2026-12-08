import { SePayPgClient } from 'sepay-pg-node';
import {
  SEPAY_CURRENCY,
  SEPAY_REQUEST_TIMEOUT_MS,
} from '../../common/constants';
import type { SepayEnvironment } from '../../config/env.validation';

// Thông tin một đơn cần trả tiền, để dựng form thanh toán SePay.
export interface ICheckoutRequest {
  orderCode: string;
  amount: number;
  description: string;
  customerId: string;
  successUrl: string;
  errorUrl: string;
  cancelUrl: string;
}

// Form thanh toán đã ký: app mở WebView rồi POST các trường này tới actionUrl (trang thanh toán của SePay).
export interface ICheckoutForm {
  actionUrl: string;
  fields: Record<string, string>;
}

// Kết quả hỏi SePay một đơn: đã thu tiền (CAPTURED), chưa thu, không có đơn bên SePay, hoặc không hỏi được (lỗi mạng).
export type SepayOrderLookup =
  'CAPTURED' | 'NOT_CAPTURED' | 'NOT_FOUND' | 'UNKNOWN';

// Hợp đồng với cổng thanh toán SePay; service chỉ biết lớp này để test thay bằng bản giả.
export abstract class SepayGateway {
  // Dựng form thanh toán đã ký chữ ký HMAC cho một đơn.
  abstract buildCheckoutForm(request: ICheckoutRequest): ICheckoutForm;

  // Hỏi SePay trạng thái đơn theo mã (order_invoice_number); lỗi mạng hay SePay lỗi thì trả UNKNOWN, không ném.
  abstract lookupOrder(orderCode: string): Promise<SepayOrderLookup>;
}

// Cấu hình cổng SePay lấy từ env.
export interface ISepayConfig {
  env: SepayEnvironment;
  merchantId: string;
  secretKey: string;
}

// Gọi SePay thật: ký form bằng SDK chính thức sepay-pg-node (đúng thuật toán của SePay), tra đơn bằng API pgapi.
export class SdkSepayGateway extends SepayGateway {
  private readonly client: SePayPgClient;

  constructor(private readonly config: ISepayConfig) {
    super();
    this.client = new SePayPgClient({
      env: config.env,
      merchant_id: config.merchantId,
      secret_key: config.secretKey,
    });
  }

  // Thứ tự trường theo SDK PHP của SePay; chữ ký ký đúng thứ tự này và form gửi đi cũng theo thứ tự này.
  buildCheckoutForm(request: ICheckoutRequest): ICheckoutForm {
    const unsigned: Record<string, string> = {
      merchant: this.config.merchantId,
      currency: SEPAY_CURRENCY,
      order_amount: String(request.amount),
      operation: 'PURCHASE',
      order_description: request.description,
      order_invoice_number: request.orderCode,
      customer_id: request.customerId,
      success_url: request.successUrl,
      error_url: request.errorUrl,
      cancel_url: request.cancelUrl,
    };
    return {
      actionUrl: this.client.checkout.initCheckoutUrl(),
      fields: {
        ...unsigned,
        signature: this.client.checkout.signFields(unsigned),
      },
    };
  }

  // GET {pgapi}/order/detail/{mã đơn} với Basic merchant:secret (giống SDK), chờ tối đa SEPAY_REQUEST_TIMEOUT_MS.
  async lookupOrder(orderCode: string): Promise<SepayOrderLookup> {
    const credentials = Buffer.from(
      `${this.config.merchantId}:${this.config.secretKey}`,
    ).toString('base64');
    try {
      const response = await fetch(
        `${SePayPgClient.baseApiUrl}/order/detail/${encodeURIComponent(orderCode)}`,
        {
          headers: { Authorization: `Basic ${credentials}` },
          signal: AbortSignal.timeout(SEPAY_REQUEST_TIMEOUT_MS),
        },
      );
      if (response.status === 404) return 'NOT_FOUND';
      if (!response.ok) return 'UNKNOWN';
      const status = readOrderStatus(await response.json());
      return status === 'CAPTURED' ? 'CAPTURED' : 'NOT_CAPTURED';
    } catch {
      return 'UNKNOWN';
    }
  }
}

// Đọc order_status trong body tra đơn ({ data: { order_status } } hoặc { order_status }); không có thì null.
function readOrderStatus(body: unknown): string | null {
  const order = isRecord(body) && isRecord(body['data']) ? body['data'] : body;
  return isRecord(order) && typeof order['order_status'] === 'string'
    ? order['order_status']
    : null;
}

// Kiểm giá trị là object thường (không phải null, mảng).
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
