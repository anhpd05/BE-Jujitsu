import { createHmac } from 'node:crypto';
import { SdkSepayGateway } from './sepay-gateway';

// Ký lại độc lập theo đặc tả SePay: "tên=giá trị" nối bằng dấu phẩy theo thứ tự trường, HMAC-SHA256 bằng secret, base64.
function signLikeSepayDocs(
  fields: Record<string, string>,
  secret: string,
): string {
  const signed = Object.entries(fields)
    .filter(([name]) => name !== 'signature')
    .map(([name, value]) => `${name}=${value}`)
    .join(',');
  return createHmac('sha256', secret).update(signed).digest('base64');
}

describe('SdkSepayGateway.buildCheckoutForm', () => {
  const gateway = new SdkSepayGateway({
    env: 'sandbox',
    merchantId: 'MERCHANT_TEST',
    secretKey: 'spsk_test_secret',
  });
  const form = gateway.buildCheckoutForm({
    orderCode: 'DH261208ABCDEFGH',
    amount: 480000,
    description: 'Thanh toan don hang DH261208ABCDEFGH',
    customerId: 'us_1',
    successUrl:
      'http://localhost:3100/api/commerce/payments/sepay/return/success?order=DH261208ABCDEFGH',
    errorUrl:
      'http://localhost:3100/api/commerce/payments/sepay/return/error?order=DH261208ABCDEFGH',
    cancelUrl:
      'http://localhost:3100/api/commerce/payments/sepay/return/cancel?order=DH261208ABCDEFGH',
  });

  it('gửi tới trang checkout sandbox của SePay', () => {
    expect(form.actionUrl).toBe(
      'https://pay-sandbox.sepay.vn/v1/checkout/init',
    );
  });

  it('đủ trường bắt buộc, số tiền là chuỗi số nguyên', () => {
    expect(form.fields).toMatchObject({
      merchant: 'MERCHANT_TEST',
      currency: 'VND',
      order_amount: '480000',
      operation: 'PURCHASE',
      order_invoice_number: 'DH261208ABCDEFGH',
    });
  });

  it('chữ ký khớp cách ký theo tài liệu SePay (đúng thứ tự trường gửi đi)', () => {
    expect(form.fields['signature']).toBe(
      signLikeSepayDocs(form.fields, 'spsk_test_secret'),
    );
  });
});
