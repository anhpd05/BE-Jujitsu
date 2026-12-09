import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import {
  catchError,
  type Observable,
  throwError,
  timeout,
  TimeoutError,
} from 'rxjs';

/** Thời gian tối đa xử lý một request trước khi trả 408 (ms). */
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

// Cắt request chạy quá lâu: quá hạn thì trả 408 REQUEST_TIMEOUT thay vì để client treo tới khi gateway ngắt.
// Chỉ ngừng chờ kết quả, không hủy việc service đang làm dở (câu truy vấn vẫn chạy nốt).
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  constructor(private readonly ms = DEFAULT_REQUEST_TIMEOUT_MS) {}

  // Bọc luồng kết quả của route bằng timeout; lỗi khác đi qua nguyên vẹn.
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      timeout(this.ms),
      catchError((error: unknown) =>
        throwError(() =>
          error instanceof TimeoutError
            ? new RequestTimeoutException('REQUEST_TIMEOUT')
            : error,
        ),
      ),
    );
  }
}
