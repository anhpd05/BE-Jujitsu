import { timingSafeEqual } from 'node:crypto';

// Một khoản tiền SePay đã thu (từ IPN hoặc từ API tra đơn) mà commerce ghi nhận. Số tiền SePay gửi dạng chuỗi.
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
  return toPaidNotice(
    order['order_invoice_number'],
    transaction,
    order['order_amount'],
  );
}

// Các khoản đã thu trong kết quả tra đơn của SePay (order.transactions): chỉ giao dịch PAYMENT + APPROVED đủ trường.
// transactions[].id trùng transaction.id của IPN, nên ghi theo đây rồi IPN tới sau sẽ bị chặn trùng.
export function readLookupPayments(
  orderCode: string,
  order: Record<string, unknown>,
): ISepayPaidNotice[] {
  const transactions = order['transactions'];
  if (!Array.isArray(transactions)) return [];
  return transactions.flatMap((transaction: unknown) => {
    if (!isRecord(transaction) || transaction['transaction_type'] !== 'PAYMENT')
      return [];
    return toPaidNotice(orderCode, transaction) ?? [];
  });
}

// Dựng khoản tiền từ một giao dịch SePay đã duyệt; thiếu mã đơn, mã giao dịch hay số tiền hợp lệ thì null.
// `fallbackAmount`: IPN có order_amount dự phòng khi giao dịch không ghi số tiền.
function toPaidNotice(
  orderCode: unknown,
  transaction: Record<string, unknown>,
  fallbackAmount?: unknown,
): ISepayPaidNotice | null {
  if (transaction['transaction_status'] !== 'APPROVED') return null;
  const transactionId = transaction['id'];
  const amount = Number(transaction['transaction_amount'] ?? fallbackAmount);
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

// Kiểm giá trị là object thường (không phải null, mảng).
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
