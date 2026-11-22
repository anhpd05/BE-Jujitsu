import { Logger } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import {
  createProxyMiddleware,
  type RequestHandler,
} from 'http-proxy-middleware';
import { belongsTo, type ServiceRoute, upstreamPath } from './services';

// FE cũng chờ tối đa 10 giây (REQUEST_TIMEOUT_MS ở BaseWeb-Jujitsu), nên gateway cắt cùng mốc.
const TIMEOUT_MS = 10_000;
const logger = new Logger('Proxy');

// Lỗi kết nối tới service: thân lỗi cùng dạng mà FE đọc ({ statusCode, code, message }).
function replyError(
  route: ServiceRoute,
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

export function createServiceProxy(route: ServiceRoute): RequestHandler {
  return createProxyMiddleware({
    target: process.env[route.urlEnv] ?? route.devUrl,
    pathFilter: (path) => belongsTo(route, path),
    pathRewrite: (path) => upstreamPath(route, path),
    proxyTimeout: TIMEOUT_MS,
    on: {
      // Client không được tự khai danh tính: service chỉ tin JWT, không tin header x-user-* (contract identity, mục 6).
      proxyReq: (proxyReq) => {
        for (const name of proxyReq.getHeaderNames()) {
          if (name.startsWith('x-user-')) proxyReq.removeHeader(name);
        }
      },
      error: (err, req, res) => replyError(route, err, req, res),
    },
  });
}
