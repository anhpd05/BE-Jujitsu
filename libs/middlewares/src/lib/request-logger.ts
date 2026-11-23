import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

// Header mang mã request: gateway gửi xuống service và trả về FE; dò log theo mã này.
export const REQUEST_ID_HEADER = 'x-request-id';
// Mã nhận từ ngoài chỉ gồm chữ, số, '.', '_', '-' và dài tối đa 64 ký tự: không cho chèn ký tự lạ vào log.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

// Thêm trường vào res.locals của Express để các middleware trong cùng request trao đổi dữ liệu có kiểu.
// Tên interface bắt buộc là `Locals` (gộp vào kiểu sẵn có của Express), nên không có tiền tố I.
declare module 'express-serve-static-core' {
  interface Locals {
    requestId: string; // logger gắn đầu tiên
    userId?: string; // `sub` của access token hợp lệ (gateway kiểm JWT gắn)
    upstreamService?: string; // service đã trả lời (proxy gắn); không có nghĩa là app này tự trả
  }
}

export interface IRequestLoggerOptions {
  // false ở gateway: luôn sinh mã mới vì client tự đặt được header; true ở service: dùng mã gateway gửi xuống.
  acceptIncomingRequestId: boolean;
  // Path không ghi log, ví dụ healthcheck Docker gọi 15 giây/lần sẽ che mất log thật.
  quietPaths: readonly string[];
  // Tên app ghi ở dòng End khi chính app trả lời (không qua service nào).
  appName: string;
}

const logger = new Logger('Http');

// Tạo middleware gắn mã request cho mỗi request rồi ghi một dòng Start và một dòng End (status, nơi trả lời, thời gian).
// Gắn bằng app.use() đầu tiên trong main.ts: request đi qua proxy không chạy qua MiddlewareConsumer của Nest.
export function createRequestLogger(options: IRequestLoggerOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const requestId = resolveRequestId(req, options.acceptIncomingRequestId);
    req.headers[REQUEST_ID_HEADER] = requestId; // proxy chuyển nguyên header của req xuống service
    res.setHeader(REQUEST_ID_HEADER, requestId);
    res.locals.requestId = requestId;

    if (req.method === 'OPTIONS' || options.quietPaths.includes(req.path)) {
      next();
      return;
    }

    // Lấy path ngay lúc đầu: proxy đổi req.url khi bỏ tên service. Không ghi query vì có thể chứa mã bí mật.
    const request = `${req.method} ${req.path}`;
    const startedAt = performance.now();
    logger.log(`→ ${request} ip=${req.ip} [${requestId}]`);

    // Dùng sự kiện 'finish' thay vì ghi đè res.send: response đi qua proxy là stream, không bao giờ gọi res.send.
    res.once('finish', () => {
      const durationMs = Math.round(performance.now() - startedAt);
      const answeredBy = res.locals.upstreamService ?? options.appName;
      const user = res.locals.userId ? ` user=${res.locals.userId}` : '';
      writeEndLine(
        res.statusCode,
        `← ${res.statusCode} ${request} ${answeredBy} ${durationMs}ms${user} [${requestId}]`,
      );
    });
    // 'close' mà chưa 'finish': client ngắt kết nối trước khi nhận xong response.
    res.once('close', () => {
      if (res.writableFinished) return;
      const durationMs = Math.round(performance.now() - startedAt);
      logger.warn(`← ABORTED ${request} ${durationMs}ms [${requestId}]`);
    });
    next();
  };
}

// Trả mã request: dùng mã client gửi nếu được phép và đúng dạng, không thì sinh UUID mới.
function resolveRequestId(
  req: Request,
  acceptIncomingRequestId: boolean,
): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  if (
    acceptIncomingRequestId &&
    typeof incoming === 'string' &&
    REQUEST_ID_PATTERN.test(incoming)
  ) {
    return incoming;
  }
  return randomUUID();
}

// Ghi dòng End theo mức: 5xx là error, 4xx là warn, còn lại là log; lọc lỗi trên Coolify theo mức.
function writeEndLine(statusCode: number, line: string): void {
  if (statusCode >= 500) logger.error(line);
  else if (statusCode >= 400) logger.warn(line);
  else logger.log(line);
}
