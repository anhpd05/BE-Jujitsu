import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { sendGatewayError } from './gateway-error';

// Đổi lỗi ở route của chính gateway (/api/health, /api/docs, path không có) sang dạng lỗi chung có requestId.
// Request /api/<service>/** không tới đây: proxy đã trả lời trước khi vào router của Nest.
@Catch()
export class GatewayExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GatewayExceptionFilter.name);

  // Nest gọi khi route ném lỗi: HttpException giữ status, lỗi khác thành 500 và ghi stack để sửa.
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      // HttpStatus là enum số nên tra ngược được tên: 404 → 'NOT_FOUND'.
      const code = HttpStatus[statusCode] ?? 'HTTP_ERROR';
      // 404 của Nest ghi lại cả URL kèm query ("Cannot GET /api/x?..."), nên trả câu cố định.
      const message =
        statusCode === HttpStatus.NOT_FOUND
          ? 'Không tìm thấy đường dẫn.'
          : exception.message;
      sendGatewayError(res, statusCode, code, message);
      return;
    }
    this.logger.error(
      exception instanceof Error ? exception.stack : String(exception),
    );
    sendGatewayError(
      res,
      HttpStatus.INTERNAL_SERVER_ERROR,
      'INTERNAL_ERROR',
      'Lỗi không mong đợi ở gateway.',
    );
  }
}
