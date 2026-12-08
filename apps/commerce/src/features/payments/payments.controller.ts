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
import { renderAutoSubmitForm, renderReturnPage } from './checkout-page';
import {
  CHECKOUT_RETURN_RESULTS,
  type CheckoutReturnResult,
  PaymentsService,
} from './payments.service';

// Mã đơn hợp lệ: DH + 6 số ngày + 8 ký tự (xem generateOrderCode).
const ORDER_CODE_PATTERN = /^DH\d{6}[A-Z0-9]{8}$/;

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
    const form = await this.payments.createCheckout(user.id, code);
    return {
      action_url: form.actionUrl,
      fields: form.fields,
      html: renderAutoSubmitForm(form),
    };
  }
}

// SePay gọi vào (IPN) và trang SePay đưa fan về; không có token nên khai @Public, IPN tự kiểm X-Secret-Key.
@Controller('payments/sepay')
export class SepayController {
  constructor(private readonly payments: PaymentsService) {}

  // Nhận IPN: sai secret → 401; mọi trường hợp đã xử lý xong (kể cả bỏ qua, gửi trùng) → 200 { success: true }.
  // Lỗi hạ tầng (DB) → 500 để SePay gửi lại.
  @Public()
  @Post('ipn')
  @HttpCode(200)
  async receiveIpn(
    @Headers('x-secret-key') secretKey: string | undefined,
    @Body() body: unknown,
  ) {
    await this.payments.handleIpn(secretKey, body);
    return { success: true };
  }

  // Trang HTML sau khi trả (success / error / cancel) cho WebView; chỉ để hiển thị, không đổi trạng thái đơn.
  @Public()
  @Get('return/:result')
  @Header('Content-Type', 'text/html; charset=utf-8')
  showReturnPage(
    @Param('result', new ParseEnumPipe(CHECKOUT_RETURN_RESULTS))
    result: CheckoutReturnResult,
    @Query('order') orderCode: string | undefined,
  ) {
    if (!orderCode || !ORDER_CODE_PATTERN.test(orderCode)) {
      throw new BadRequestException('INVALID_ORDER_CODE');
    }
    return renderReturnPage(result, orderCode);
  }
}
