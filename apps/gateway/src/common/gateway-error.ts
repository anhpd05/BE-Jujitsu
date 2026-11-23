import type { IErrorBody } from '@org/contracts/error-body';
import type { Response } from 'express';
import { GATEWAY_SERVICE_NAME } from './constants';

// Trả lỗi JSON do chính gateway tạo (401, 404, 503, 504...), kèm mã request để FE báo lỗi và dò log.
// Proxy, kiểm JWT và exception filter cùng gọi hàm này nên mọi lỗi của gateway có một dạng.
export function sendGatewayError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
): void {
  // Service đã bắt đầu trả response (header đã gửi) thì không ghi đè được nữa, chỉ đóng lại.
  if (res.headersSent) {
    res.end();
    return;
  }
  const body: IErrorBody = {
    statusCode,
    code,
    message,
    requestId: res.locals.requestId,
    service: GATEWAY_SERVICE_NAME,
  };
  res.status(statusCode).json(body);
}
