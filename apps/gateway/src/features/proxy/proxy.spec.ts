import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { Logger } from '@nestjs/common';
import type { IErrorBody } from '@org/contracts/error-body';
import { createRequestLogger } from '@org/middlewares/request-logger';
import express from 'express';
import { createServiceProxy, removeClientIdentityHeaders } from './proxy';
import type { IServiceRoute } from './services';

const TEST_TIMEOUT_MS = 200;
const IDENTITY_ROUTE: IServiceRoute = {
  name: 'identity',
  urlEnv: 'IDENTITY_URL',
  stripName: true,
};

// Những gì service giả nhận được ở request gần nhất.
interface IReceivedRequest {
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}

// Mở server trên cổng ngẫu nhiên của 127.0.0.1 và trả địa chỉ gốc.
async function listenOnRandomPort(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('server chưa nghe cổng TCP');
  }
  return `http://127.0.0.1:${address.port}`;
}

// Đóng server, ngắt cả kết nối đang treo (route /api/slow).
async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  server.close();
  await once(server, 'close');
}

describe('createServiceProxy', () => {
  let upstream: Server;
  let upstreamUrl: string;
  let gateway: Server;
  let gatewayUrl: string;
  let received: IReceivedRequest | undefined;

  // Dựng gateway giống main.ts (logger rồi proxy) chuyển request tới `targetUrl`.
  async function startGateway(targetUrl: string): Promise<void> {
    const app = express();
    app.disable('x-powered-by'); // như main.ts, để header còn lại (nếu có) chỉ có thể đến từ service
    app.use(
      createRequestLogger({
        acceptIncomingRequestId: false,
        quietPaths: [],
        appName: 'gateway',
      }),
    );
    // Đứng thay cho CORS ở main.ts: đặt Vary: Origin trước khi service trả lời.
    app.use((_req, res, next) => {
      res.vary('Origin');
      next();
    });
    app.use(removeClientIdentityHeaders);
    app.use(createServiceProxy(IDENTITY_ROUTE, targetUrl, TEST_TIMEOUT_MS));
    gateway = createServer(app);
    gatewayUrl = await listenOnRandomPort(gateway);
  }

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    received = undefined;
    // Service giả: ghi lại request rồi trả cookie + X-Powered-By; /api/slow không trả lời để thử 504.
    upstream = createServer((req, res) => {
      if (req.url === '/api/slow') return;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received = {
          path: req.url ?? '',
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        };
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': 'admin_refresh=abc; HttpOnly',
          'X-Powered-By': 'UpstreamFramework',
          // Header chỉ gateway được đặt: service gửi thì phải bị bỏ
          'Access-Control-Allow-Origin': '*',
          'X-Request-Id': 'upstream-made-id',
          Vary: 'Accept-Encoding',
        });
        res.end('{"ok":true}');
      });
    });
    upstreamUrl = await listenOnRandomPort(upstream);
  });

  afterEach(async () => {
    await closeServer(gateway);
    if (upstream.listening) await closeServer(upstream);
    jest.restoreAllMocks();
  });

  it('chuyển nguyên body, bỏ /identity khỏi path, gửi mã request và X-Forwarded-For xuống service', async () => {
    await startGateway(upstreamUrl);
    const body = JSON.stringify({
      email: 'a@b.vn',
      password: 'x'.repeat(5000),
    });
    const res = await fetch(`${gatewayUrl}/api/identity/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'admin' },
      body,
    });

    expect(res.status).toBe(200);
    expect(received?.path).toBe('/api/auth/login');
    expect(received?.body).toBe(body);
    expect(received?.headers['x-request-id']).toBe(
      res.headers.get('x-request-id'),
    );
    expect(received?.headers['x-forwarded-for']).toBe('127.0.0.1');
    expect(received?.headers['x-user-id']).toBeUndefined();
  });

  it('Set-Cookie của service về tới client; CORS, mã request, X-Powered-By của service bị bỏ; Vary được gộp', async () => {
    await startGateway(upstreamUrl);
    const res = await fetch(`${gatewayUrl}/api/identity/admin/auth/refresh`);

    expect(res.headers.get('set-cookie')).toBe('admin_refresh=abc; HttpOnly');
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('x-request-id')).toBe(
      received?.headers['x-request-id'],
    ); // mã gateway sinh, không phải mã của service
    expect(res.headers.get('vary')).toBe('Origin, Accept-Encoding');
  });

  it('service tắt → 503 dạng lỗi chung có requestId', async () => {
    await closeServer(upstream);
    await startGateway(upstreamUrl);
    const res = await fetch(`${gatewayUrl}/api/identity/me`);
    const body = (await res.json()) as IErrorBody;

    expect(res.status).toBe(503);
    expect(body).toEqual({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: expect.any(String),
      requestId: res.headers.get('x-request-id'),
      service: 'gateway',
    });
  });

  it('service trả lời chậm hơn thời gian chờ → 504', async () => {
    await startGateway(upstreamUrl);
    const res = await fetch(`${gatewayUrl}/api/identity/slow`);
    const body = (await res.json()) as IErrorBody;

    expect(res.status).toBe(504);
    expect(body.code).toBe('GATEWAY_TIMEOUT');
  });
});
