import type { ICheckoutForm } from './sepay-gateway';
import type { CheckoutReturnResult } from './payments.service';

// Thoát ký tự đặc biệt của HTML để chèn giá trị vào thuộc tính / nội dung mà không vỡ trang (chặn chèn mã).
function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ] ?? char,
  );
}

// Trang HTML tự gửi form thanh toán tới SePay: app mở chuỗi này trong WebView (loadHtml) là chuyển ngay sang SePay.
export function renderAutoSubmitForm(form: ICheckoutForm): string {
  const inputs = Object.entries(form.fields)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
    )
    .join('');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Đang chuyển tới SePay</title></head><body><p>Đang chuyển tới trang thanh toán SePay…</p><form id="sepay" method="POST" action="${escapeHtml(form.actionUrl)}">${inputs}<noscript><button type="submit">Tiếp tục thanh toán</button></noscript></form><script>document.getElementById('sepay').submit();</script></body></html>`;
}

// Câu hiện cho fan trên trang SePay đưa về. Thành công chỉ là "đang xác nhận": tiền chỉ được ghi khi IPN tới.
const RETURN_MESSAGES: Record<
  CheckoutReturnResult,
  { title: string; body: string }
> = {
  success: {
    title: 'Đang xác nhận thanh toán',
    body: 'SePay đã nhận yêu cầu thanh toán. Đơn hàng sẽ chuyển sang "Đã thanh toán" sau ít giây, bạn có thể quay lại ứng dụng.',
  },
  error: {
    title: 'Thanh toán chưa thành công',
    body: 'Giao dịch bị lỗi. Bạn có thể quay lại ứng dụng và thanh toán lại trước khi đơn hết hạn.',
  },
  cancel: {
    title: 'Bạn đã hủy thanh toán',
    body: 'Đơn hàng vẫn giữ trong thời gian chờ thanh toán. Quay lại ứng dụng để thanh toán lại hoặc hủy đơn.',
  },
};

// Trang HTML SePay đưa fan về sau khi trả (success/error/cancel); app nhận ra URL này trong WebView để đóng lại.
export function renderReturnPage(
  result: CheckoutReturnResult,
  orderCode: string,
): string {
  const message = RETURN_MESSAGES[result];
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(message.title)}</title></head><body><h1>${escapeHtml(message.title)}</h1><p>Mã đơn: <b>${escapeHtml(orderCode)}</b></p><p>${escapeHtml(message.body)}</p></body></html>`;
}
