import { HttpStatus, Logger } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { REQUEST_ID_HEADER } from '@org/middlewares/request-logger';
import type { NextFunction, Request, Response } from 'express';
import {
  createProxyMiddleware,
  type RequestHandler,
} from 'http-proxy-middleware';
import { sendGatewayError } from '../../common/gateway-error';
import { isServicePath, type IServiceRoute, toUpstreamPath } from './services';

const logger = new Logger('Proxy');

// Client không được tự khai danh tính: service chỉ tin JWT, không tin header x-user-* (contract identity, mục 6).
// Xóa ngay trên request đến (không đợi sự kiện proxyReq: http-proxy bỏ qua sự kiện đó khi có header Expect).
export function removeClientIdentityHeaders(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  deleteIdentityHeaders(req);
  next();
}

// Dùng chung cho request thường và request nâng cấp WebSocket (score-socket.proxy.ts).
export function deleteIdentityHeaders(req: IncomingMessage): void {
  for (const name of Object.keys(req.headers)) {
    if (name.startsWith('x-user-')) delete req.headers[name];
  }
}

// Bỏ header của service mà chỉ gateway được quyết: CORS, mã request, X-Powered-By (lộ framework).
// Vary của service gộp vào Vary gateway đã đặt (Origin của CORS), không ghi đè.
function removeGatewayOwnedUpstreamHeaders(
  proxyRes: IncomingMessage,
  res: Response,
): void {
  for (const name of Object.keys(proxyRes.headers)) {
    if (name.startsWith('access-control-')) delete proxyRes.headers[name];
  }
  delete proxyRes.headers[REQUEST_ID_HEADER];
  delete proxyRes.headers['x-powered-by'];
  const upstreamVary = proxyRes.headers.vary;
  if (upstreamVary) {
    res.vary(upstreamVary);
    delete proxyRes.headers.vary;
  }
}

// Trả 503 (service không trả lời) hoặc 504 (quá `timeoutMs`) bằng thân lỗi chung có requestId.
function sendServiceUnreachable(
  route: IServiceRoute,
  err: NodeJS.ErrnoException,
  req: Request,
  res: Response | Socket,
): void {
  // http-proxy hủy request khi quá proxyTimeout nên lỗi quá giờ đến dưới dạng ECONNRESET.
  const timedOut = err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT';
  // Không ghi path: dòng End của logger đã có path (không kèm query, có thể chứa mã bí mật).
  logger.warn(
    `${route.name} ${err.code ?? err.message} [${req.headers[REQUEST_ID_HEADER]}]`,
  );
  // res là Socket khi request là WebSocket; đường này không nhận WebSocket (xem ScoreSocketProxy) nên chỉ đóng.
  if (!('locals' in res)) {
    res.destroy();
    return;
  }
  if (timedOut) {
    sendGatewayError(
      res,
      HttpStatus.GATEWAY_TIMEOUT,
      'GATEWAY_TIMEOUT',
      'Máy chủ phản hồi quá lâu, thử lại sau.',
    );
    return;
  }
  sendGatewayError(
    res,
    HttpStatus.SERVICE_UNAVAILABLE,
    'SERVICE_UNAVAILABLE',
    'Dịch vụ tạm thời không sẵn sàng, thử lại sau.',
  );
}

// Tạo middleware chuyển request /api/<service>/** tới `targetUrl`; response của service chuyển nguyên về client.
// Service lỗi hoặc quá `timeoutMs` thì trả JSON 503/504 thay vì treo.
export function createServiceProxy(
  route: IServiceRoute,
  targetUrl: string,
  timeoutMs: number,
): RequestHandler<Request, Response> {
  return createProxyMiddleware<Request, Response>({
    target: targetUrl,
    pathFilter: (path) => isServicePath(route, path), // chỉ proxy request /api/<service>/**, không proxy /api/identityx
    pathRewrite: (path) => toUpstreamPath(route, path), // bỏ tên service nếu service còn cờ stripName
    proxyTimeout: timeoutMs,
    // Thêm X-Forwarded-For/Proto/Host: service đọc IP thật của người dùng (khóa đăng nhập theo email + IP).
    xfwd: true,
    on: {
      // Service đã trả lời: ghi tên service cho dòng log End rồi bỏ header chỉ gateway được đặt.
      proxyRes: (proxyRes, _req, res) => {
        res.locals.upstreamService = route.name;
        removeGatewayOwnedUpstreamHeaders(proxyRes, res);
      },
      error: (err, req, res) => sendServiceUnreachable(route, err, req, res),
    },
  });
}
