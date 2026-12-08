import { timingSafeEqual } from 'node:crypto';
import { isRecord } from './sepay-gateway';

// Phần IPN của SePay mà commerce dùng (xem developer.sepay.vn → Cổng thanh toán → IPN). Số tiền SePay gửi dạng chuỗi.
export interface ISepayPaidNotice {
  orderCode: string;
  transactionId: string;
  paymentMethod: string | null;
  amount: number;
}

// So secret trong header X-Secret-Key với SEPAY_IPN_SECRET theo thời gian cố định (không lộ độ dài khớp qua thời gian).
export function isValidIpnSecret(
  received: string | undefined,
  expected: string,
): boolean {
  if (typeof received !== 'string') return false;
  const receivedBytes = Buffer.from(received, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return (
    receivedBytes.length === expectedBytes.length &&
    timingSafeEqual(receivedBytes, expectedBytes)
  );
}

// Lấy thông báo "đã thu tiền" từ body IPN: chỉ nhận ORDER_PAID + order CAPTURED + giao dịch APPROVED, đủ mã đơn,
// mã giao dịch, số tiền hợp lệ. Thông báo khác (TRANSACTION_VOID, chưa duyệt, thiếu trường) trả null để bỏ qua.
export function readPaidNotice(body: unknown): ISepayPaidNotice | null {
  if (!isRecord(body) || body['notification_type'] !== 'ORDER_PAID')
    return null;
  const order = body['order'];
  const transaction = body['transaction'];
  if (!isRecord(order) || !isRecord(transaction)) return null;
  if (order['order_status'] !== 'CAPTURED') return null;
  if (transaction['transaction_status'] !== 'APPROVED') return null;

  const orderCode = order['order_invoice_number'];
  const transactionId = transaction['id'];
  const amount = Number(
    transaction['transaction_amount'] ?? order['order_amount'],
  );
  if (typeof orderCode !== 'string' || orderCode === '') return null;
  if (typeof transactionId !== 'string' || transactionId === '') return null;
  if (!Number.isFinite(amount) || amount < 0) return null;
  const paymentMethod = transaction['payment_method'];
  return {
    orderCode,
    transactionId,
    paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : null,
    amount,
  };
}

// Mã nhận diện đọc từ body IPN bất kỳ (kể cả không hợp lệ) để ghi log: thiếu, sai kiểu thì null, cắt còn 64 ký tự.
export interface ISepayIpnRefs {
  notificationType: string | null;
  orderCode: string | null;
  providerTransactionId: string | null;
}

export function readIpnRefs(body: unknown): ISepayIpnRefs {
  if (!isRecord(body)) {
    return {
      notificationType: null,
      orderCode: null,
      providerTransactionId: null,
    };
  }
  const order = body['order'];
  const transaction = body['transaction'];
  return {
    notificationType: shortText(body['notification_type']),
    orderCode: isRecord(order)
      ? shortText(order['order_invoice_number'])
      : null,
    providerTransactionId: isRecord(transaction)
      ? shortText(transaction['id'])
      : null,
  };
}

// Chuỗi khác rỗng, cắt vừa cột varchar(64) để insert log không bao giờ lỗi vì dữ liệu dài.
function shortText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, 64) : null;
}
