import { readLookupPayments } from './sepay-ipn';

// data của GET pgapi /v1/order/detail/{mã đơn} đúng dạng SePay trả (đã gọi thử LIVE), số tiền dạng chuỗi.
function buildLookupOrder(transactions: unknown[]) {
  return {
    order_invoice_number: 'DH261208WM2QQKZC',
    order_status: 'CAPTURED',
    order_amount: '32000.00',
    transactions,
  };
}

const APPROVED_PAYMENT = {
  id: '741c0df9-f328-11f1-8895-0afffe87053b',
  payment_method: 'BANK_TRANSFER',
  transaction_type: 'PAYMENT',
  transaction_amount: '32000',
  transaction_status: 'APPROVED',
};

describe('readLookupPayments', () => {
  it('giao dịch PAYMENT đã duyệt → khoản tiền cùng mã giao dịch với IPN, số tiền là số', () => {
    expect(
      readLookupPayments(
        'DH261208WM2QQKZC',
        buildLookupOrder([APPROVED_PAYMENT]),
      ),
    ).toEqual([
      {
        orderCode: 'DH261208WM2QQKZC',
        transactionId: '741c0df9-f328-11f1-8895-0afffe87053b',
        paymentMethod: 'BANK_TRANSFER',
        amount: 32000,
      },
    ]);
  });

  it('bỏ giao dịch bị từ chối, giao dịch hoàn tiền và giao dịch thiếu mã', () => {
    const order = buildLookupOrder([
      { ...APPROVED_PAYMENT, id: 'declined', transaction_status: 'DECLINED' },
      { ...APPROVED_PAYMENT, id: 'refund', transaction_type: 'REFUND' },
      { ...APPROVED_PAYMENT, id: '' },
      { ...APPROVED_PAYMENT, transaction_amount: 'abc' },
    ]);
    expect(readLookupPayments('DH261208WM2QQKZC', order)).toEqual([]);
  });

  it('không có danh sách giao dịch → rỗng (job coi như chưa biết, đợi lượt sau)', () => {
    expect(
      readLookupPayments('DH261208WM2QQKZC', { order_status: 'CAPTURED' }),
    ).toEqual([]);
  });
});
