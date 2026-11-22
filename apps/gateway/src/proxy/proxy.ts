import { Logger } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import {
  createProxyMiddleware,
  type RequestHandler,
} from 'http-proxy-middleware';
import { isServicePath, type IServiceRoute, toUpstreamPath } from './services';

// FE cũng chờ tối đa 10 giây (REQUEST_TIMEOUT_MS ở BaseWeb-Jujitsu), nên gateway cắt cùng mốc.
const PROXY_TIMEOUT_MS = 10_000;
const logger = new Logger('Proxy');

// Trả 503 (service không trả lời) hoặc 504 (quá giờ) cùng dạng thân lỗi mà FE đọc ({ statusCode, code, message }).
function sendServiceUnreachable(
  route: IServiceRoute,
  err: NodeJS.ErrnoException,
  req: IncomingMessage,
  res: ServerResponse | Socket,
) {
  const timedOut = err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT';
  const statusCode = timedOut ? 504 : 503;
  logger.warn(
    `${req.method} ${req.url} → ${route.name} ${err.code ?? err.message} ${statusCode}`,
  );
  // res là Socket khi request là WebSocket; chưa proxy WebSocket nên chỉ đóng kết nối.
  if (!('writeHead' in res)) {
    res.destroy();
    return;
  }
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      statusCode,
      code: timedOut ? 'GATEWAY_TIMEOUT' : 'SERVICE_UNAVAILABLE',
      message: timedOut
        ? 'Máy chủ phản hồi quá lâu, thử lại sau.'
        : 'Dịch vụ tạm thời không sẵn sàng, thử lại sau.',
      service: 'gateway',
    }),
  );
}

// Tạo middleware chuyển request /api/<service>/** sang service đó; service lỗi thì trả JSON 503/504 thay vì treo.
export function createServiceProxy(route: IServiceRoute): RequestHandler {
  return createProxyMiddleware({
    target: process.env[route.urlEnv] ?? route.devUrl,
    pathFilter: (path) => isServicePath(route, path), // chỉ proxy request /api/<service>/**, không proxy /api/identityx
    pathRewrite: (path) => toUpstreamPath(route, path), // bỏ tên service nếu service còn cờ stripName
    proxyTimeout: PROXY_TIMEOUT_MS,
    on: {
      // Client không được tự khai danh tính: service chỉ tin JWT, không tin header x-user-* (contract identity, mục 6).
      proxyReq: (proxyReq) => {
        for (const name of proxyReq.getHeaderNames()) {
          if (name.startsWith('x-user-')) proxyReq.removeHeader(name);
        }
      },
      error: (err, req, res) => sendServiceUnreachable(route, err, req, res),
    },
  });
}
