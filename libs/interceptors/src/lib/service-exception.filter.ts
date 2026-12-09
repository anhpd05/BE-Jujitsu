import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { IErrorBody } from '@org/contracts/error-body';
import type { Request, Response } from 'express';

/** Header gateway gắn vào mọi request (cùng tên với REQUEST_ID_HEADER của @org/middlewares). */
const REQUEST_ID_HEADER = 'x-request-id';
/** Mã nghiệp vụ của service đặt trong message, vd. 'MISSION_NOT_FOUND'. */
const BUSINESS_CODE_PATTERN = /^[A-Z][A-Z0-9_]+$/;

/** Thân lỗi của service: dạng IErrorBody chung, thêm `details` khi lỗi validate có nhiều dòng. */
export interface IServiceErrorBody extends IErrorBody {
  details?: string[];
}

// Đưa mọi lỗi của một service về một dạng { statusCode, code, message, requestId, service } giống gateway,
// để FE đọc `code` để rẽ nhánh và báo `requestId` khi gặp lỗi. Lỗi không phải HttpException thành 500, ghi stack
// vào log và không lộ nội dung ra ngoài.
@Catch()
export class ServiceExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ServiceExceptionFilter.name);

  constructor(private readonly service: string) {}

  // Nest gọi khi route ném lỗi; response đã gửi một phần thì chỉ đóng lại.
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    if (res.headersSent) {
      res.end();
      return;
    }
    const requestId = headerValue(req.headers[REQUEST_ID_HEADER]);
    if (!(exception instanceof HttpException)) {
      this.logger.error(
        exception instanceof Error ? exception.stack : String(exception),
        requestId,
      );
    }
    const body = buildErrorBody(exception, this.service, requestId);
    res.status(body.statusCode).json(body);
  }
}

// Dựng thân lỗi từ một exception bất kỳ.
export function buildErrorBody(
  exception: unknown,
  service: string,
  requestId: string,
): IServiceErrorBody {
  if (!(exception instanceof HttpException)) {
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Lỗi không mong đợi.',
      requestId,
      service,
    };
  }
  const statusCode = exception.getStatus();
  const raw = exception.getResponse();
  const message =
    typeof raw === 'string'
      ? raw
      : ((raw as { message?: string | string[] }).message ?? exception.message);
  // Validate: message là mảng các dòng lỗi của từng trường.
  if (Array.isArray(message)) {
    return {
      statusCode,
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu không hợp lệ.',
      details: message,
      requestId,
      service,
    };
  }
  return {
    statusCode,
    code: BUSINESS_CODE_PATTERN.test(message)
      ? message
      : (HttpStatus[statusCode] ?? 'HTTP_ERROR'),
    message,
    requestId,
    service,
  };
}

// Header có thể là chuỗi, mảng hoặc không có; chỉ lấy giá trị đầu, rỗng nếu thiếu.
function headerValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}
