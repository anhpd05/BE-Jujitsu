import { API_GLOBAL_PREFIX } from '../../common/constants';
import type { OrderStatus } from '../orders/entities/shop-order.entity';
import type { ICheckoutForm } from './sepay-gateway';
import type { CheckoutReturnResult } from './payments.service';

// Trang trả về hỏi lại trạng thái đơn mỗi 3 giây, tối đa 90 giây chờ IPN; hết giờ vẫn báo app với PENDING_PAYMENT.
const RETURN_PAGE_POLL_MS = 3_000;
const RETURN_PAGE_WAIT_MS = 90_000;

// Trạng thái cho thấy đơn đã được ghi nhận thanh toán (IPN đã tới).
const PAID_ORDER_STATUSES: readonly OrderStatus[] = [
  'PAID',
  'APPROVED',
  'SHIPPING',
  'DELIVERED',
  'COMPLETED',
];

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

// Câu hiện cho fan: theo trạng thái đơn trong DB (nguồn sự thật), đơn còn chờ thì theo kết quả SePay báo trên URL.
// `waiting`: trang trả về còn đang hỏi lại trạng thái (chưa hết 90 giây).
function describePayment(
  result: CheckoutReturnResult,
  status: OrderStatus,
  waiting: boolean,
): { title: string; body: string } {
  if (PAID_ORDER_STATUSES.includes(status)) {
    return {
      title: 'Thanh toán thành công',
      body: 'Đơn hàng đã được ghi nhận thanh toán. Bạn có thể quay lại ứng dụng.',
    };
  }
  if (status === 'REFUND_PENDING' || status === 'REFUNDED') {
    return {
      title: 'Đơn đã hủy, tiền sẽ được hoàn',
      body: 'Khoản tiền tới sau khi đơn hết hạn hoặc bị hủy. BTC sẽ liên hệ để hoàn tiền.',
    };
  }
  if (status === 'CANCELLED') {
    return {
      title: 'Đơn hàng đã hủy',
      body: 'Đơn đã hết thời gian thanh toán hoặc bị hủy. Bạn có thể đặt lại trong ứng dụng.',
    };
  }
  if (result === 'error') {
    return {
      title: 'Thanh toán chưa thành công',
      body: 'Giao dịch bị lỗi. Bạn có thể quay lại ứng dụng và thanh toán lại trước khi đơn hết hạn.',
    };
  }
  if (result === 'cancel') {
    return {
      title: 'Bạn đã hủy thanh toán',
      body: 'Đơn hàng vẫn giữ trong thời gian chờ thanh toán. Quay lại ứng dụng để thanh toán lại hoặc hủy đơn.',
    };
  }
  return waiting
    ? {
        title: 'Đang xác nhận thanh toán',
        body: 'Đang chờ SePay xác nhận khoản tiền, trang sẽ tự cập nhật sau ít giây.',
      }
    : {
        title: 'Chưa nhận được xác nhận',
        body: 'SePay chưa báo về khoản tiền. Nếu bạn đã chuyển tiền, đơn sẽ tự chuyển sang "Đã thanh toán"; xem lại trong mục Đơn hàng.',
      };
}

// Khung trang HTML chung của trang trả về và trang kết thúc.
function renderResultPage(
  message: { title: string; body: string },
  orderCode: string,
  extraHtml = '',
): string {
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(message.title)}</title></head><body><h1>${escapeHtml(message.title)}</h1><p>Mã đơn: <b>${escapeHtml(orderCode)}</b></p><p>${escapeHtml(message.body)}</p>${extraHtml}</body></html>`;
}

// Script trang trả về: đơn còn chờ và SePay báo success thì hỏi lại trạng thái tới khi khác PENDING_PAYMENT hoặc hết
// giờ; rồi báo app qua window.ReactNativeWebView.postMessage và chuyển sang URL done (app bắt URL này nếu không dùng
// onMessage). Biến `done` chặn báo hai lần.
const RETURN_PAGE_SCRIPT = `(function () {
  var c = JSON.parse(document.getElementById('payment-config').textContent);
  var done = false;
  function finish(status) {
    if (done) return;
    done = true;
    var message = { type: 'PAYMENT_RESULT', order_code: c.orderCode, result: c.result, status: status };
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
    location.replace(c.doneUrl + '&status=' + encodeURIComponent(status));
  }
  if (c.status !== 'PENDING_PAYMENT' || c.result !== 'success') return finish(c.status);
  var deadline = Date.now() + c.waitMs;
  function next() {
    if (Date.now() >= deadline) return finish('PENDING_PAYMENT');
    setTimeout(poll, c.pollMs);
  }
  function poll() {
    fetch(c.statusUrl, { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.status !== 'PENDING_PAYMENT') return finish(data.status);
        next();
      }, next);
  }
  next();
})();`;

// Trang HTML SePay đưa fan về (success/error/cancel): hiện trạng thái đơn hiện tại, rồi script ở trên báo cho app.
export function renderReturnPage(
  result: CheckoutReturnResult,
  orderCode: string,
  status: OrderStatus,
): string {
  const base = `/${API_GLOBAL_PREFIX}/payments/sepay`;
  const code = encodeURIComponent(orderCode);
  const config = {
    orderCode,
    result,
    status,
    statusUrl: `${base}/status/${code}`,
    doneUrl: `${base}/done?order=${code}&result=${result}`,
    pollMs: RETURN_PAGE_POLL_MS,
    waitMs: RETURN_PAGE_WAIT_MS,
  };
  // Thoát "<" để chuỗi JSON không đóng được thẻ <script>.
  const configJson = JSON.stringify(config).replace(/</g, '\\u003c');
  return renderResultPage(
    describePayment(result, status, true),
    orderCode,
    `<script type="application/json" id="payment-config">${configJson}</script><script>${RETURN_PAGE_SCRIPT}</script>`,
  );
}

// Trang kết thúc (URL done): chỉ hiện trạng thái đơn đọc lại từ DB, không script; app thường đã đóng WebView trước đó.
export function renderDonePage(
  result: CheckoutReturnResult,
  orderCode: string,
  status: OrderStatus,
): string {
  return renderResultPage(describePayment(result, status, false), orderCode);
}
