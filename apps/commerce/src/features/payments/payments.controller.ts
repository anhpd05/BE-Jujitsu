import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseEnumPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Public, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import {
  renderAutoSubmitForm,
  renderDonePage,
  renderReturnPage,
} from './checkout-page';
import {
  CHECKOUT_RETURN_RESULTS,
  type CheckoutReturnResult,
  PaymentsService,
} from './payments.service';
import type { ICheckoutForm } from './sepay-gateway';

// Mã đơn hợp lệ: DH (đơn hàng) hoặc VE (đơn vé) + 6 số ngày + 8 ký tự (xem generateOrderCode).
const ORDER_CODE_PATTERN = /^(?:DH|VE)\d{6}[A-Z0-9]{8}$/;

// Mã đơn trên URL công khai: sai dạng thì 400 INVALID_ORDER_CODE, không chạm DB.
function requireOrderCode(code: string | undefined): string {
  if (!code || !ORDER_CODE_PATTERN.test(code)) {
    throw new BadRequestException('INVALID_ORDER_CODE');
  }
  return code;
}

// Fan mở thanh toán cho đơn của mình.
@Controller('me/orders')
export class MyCheckoutController {
  constructor(private readonly payments: PaymentsService) {}

  // Trả form thanh toán SePay đã ký: action_url + fields (tự dựng form POST) và html (trang tự gửi form, nạp thẳng vào
  // WebView). Đơn không chờ thanh toán thì 409 ORDER_STATUS_INVALID, quá hạn thì 409 ORDER_PAYMENT_EXPIRED.
  @UserRoute()
  @Post(':code/checkout')
  @HttpCode(200)
  async createCheckout(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toCheckoutResponse(
      await this.payments.createCheckout(user.id, code),
    );
  }
}

// Fan mở thanh toán cho đơn vé của mình; cùng response và mã lỗi với đơn hàng.
@Controller('me/ticket-orders')
export class MyTicketCheckoutController {
  constructor(private readonly payments: PaymentsService) {}

  // Trả form thanh toán SePay đã ký cho đơn vé.
  @UserRoute()
  @Post(':code/checkout')
  @HttpCode(200)
  async createCheckout(
    @CurrentUser() user: IAuthUser,
    @Param('code') code: string,
  ) {
    return toCheckoutResponse(
      await this.payments.createTicketCheckout(user.id, code),
    );
  }
}

// Đổi form đã ký sang response, kèm trang HTML tự gửi form.
function toCheckoutResponse(form: ICheckoutForm) {
  return {
    action_url: form.actionUrl,
    fields: form.fields,
    html: renderAutoSubmitForm(form),
  };
}

// SePay gọi vào (IPN), trang SePay đưa fan về và các route trang đó dùng; không có token nên khai @Public, IPN tự kiểm
// X-Secret-Key. Trang và trạng thái không cache, không gửi Referer (URL có mã đơn).
@Controller('payments/sepay')
export class SepayController {
  constructor(private readonly payments: PaymentsService) {}

  // Nhận IPN: sai secret → 401; mọi trường hợp đã xử lý xong (kể cả bỏ qua, gửi trùng) → 200 { success: true }.
  // Lỗi hạ tầng (DB) → 500 để SePay gửi lại. Mọi lần gọi đều ghi payment_ipn_logs.
  @Public()
  @Post('ipn')
  @HttpCode(200)
  async receiveIpn(
    @Headers('x-secret-key') secretKey: string | undefined,
    @Headers('x-forwarded-for') forwardedFor: string | undefined,
    @Body() body: unknown,
  ) {
    await this.payments.handleIpn(secretKey, body, forwardedFor);
    return { success: true };
  }

  // Trang HTML sau khi trả (success / error / cancel) cho WebView: hiện trạng thái đơn, chờ IPN rồi báo app
  // (postMessage PAYMENT_RESULT + chuyển sang /done). Chỉ đọc, không đổi trạng thái đơn.
  @Public()
  @Get('return/:result')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async showReturnPage(
    @Param('result', new ParseEnumPipe(CHECKOUT_RETURN_RESULTS))
    result: CheckoutReturnResult,
    @Query('order') order: string | undefined,
  ) {
    const orderCode = requireOrderCode(order);
    const status = await this.payments.getOrderStatus(orderCode);
    return renderReturnPage(result, orderCode, status);
  }

  // Trạng thái đơn cho trang trả về hỏi lại: chỉ { order_code, status }, không lộ thông tin khác. Không có đơn → 404.
  @Public()
  @Get('status/:code')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async getStatus(@Param('code') code: string) {
    const orderCode = requireOrderCode(code);
    const status = await this.payments.getOrderStatus(orderCode);
    return { order_code: orderCode, status };
  }

  // Trang kết thúc trang trả về chuyển tới: app bắt URL này (query status) nếu không dùng postMessage. Trang tự đọc lại
  // trạng thái từ DB, không tin query status.
  @Public()
  @Get('done')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async showDonePage(
    @Query('order') order: string | undefined,
    @Query('result', new ParseEnumPipe(CHECKOUT_RETURN_RESULTS))
    result: CheckoutReturnResult,
  ) {
    const orderCode = requireOrderCode(order);
    const status = await this.payments.getOrderStatus(orderCode);
    return renderDonePage(result, orderCode, status);
  }
}
