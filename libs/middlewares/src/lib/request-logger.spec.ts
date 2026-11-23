import { once } from 'node:events';
import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import express from 'express';
import {
  createRequestLogger,
  type IRequestLoggerOptions,
  REQUEST_ID_HEADER,
} from './request-logger';

const UUID_PATTERN = /^[0-9a-f-]{36}$/;

// Dựng app Express thật: logger + vài route trả status cố định; trả địa chỉ gốc để gọi bằng fetch.
async function startApp(
  options: Partial<IRequestLoggerOptions> = {},
): Promise<{ server: Server; baseUrl: string }> {
  const app = express();
  app.use(
    createRequestLogger({
      acceptIncomingRequestId: false,
      quietPaths: ['/api/health'],
      appName: 'gateway',
      ...options,
    }),
  );
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/api/identity/me', (_req, res) => {
    res.locals.upstreamService = 'identity';
    res.locals.userId = 'user-1';
    res.json({ id: 'user-1' });
  });
  app.get('/api/echo-id', (req, res) => {
    res.json({ seen: req.headers[REQUEST_ID_HEADER] });
  });
  app.get('/api/missing', (_req, res) => {
    res.status(404).end();
  });
  app.get('/api/down', (_req, res) => {
    res.status(503).end();
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('server chưa nghe cổng TCP');
  }
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

// Đóng server; dòng End ghi trong 'finish' nên chờ server đóng hẳn để log đã được gọi.
async function stopServer(server: Server): Promise<void> {
  server.close();
  await once(server, 'close');
}

describe('createRequestLogger', () => {
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('gateway bỏ mã client tự gửi, sinh mã mới và trả về qua header', async () => {
    const { server, baseUrl } = await startApp();
    const res = await fetch(`${baseUrl}/api/echo-id`, {
      headers: { [REQUEST_ID_HEADER]: 'client-made-id' },
    });
    const body = (await res.json()) as { seen: string };
    await stopServer(server);

    const requestId = res.headers.get(REQUEST_ID_HEADER);
    expect(requestId).toMatch(UUID_PATTERN);
    expect(body.seen).toBe(requestId); // route phía sau (proxy) nhận cùng mã
  });

  it('service dùng lại mã hợp lệ của gateway, mã sai dạng thì sinh mới', async () => {
    const { server, baseUrl } = await startApp({
      acceptIncomingRequestId: true,
    });
    const kept = await fetch(`${baseUrl}/api/echo-id`, {
      headers: { [REQUEST_ID_HEADER]: 'abc-123' },
    });
    const replaced = await fetch(`${baseUrl}/api/echo-id`, {
      headers: { [REQUEST_ID_HEADER]: 'a b' },
    });
    await stopServer(server);

    expect(kept.headers.get(REQUEST_ID_HEADER)).toBe('abc-123');
    expect(replaced.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_PATTERN);
  });

  it('dòng End có status, nơi trả lời, user và cùng mã với dòng Start', async () => {
    const { server, baseUrl } = await startApp();
    const res = await fetch(`${baseUrl}/api/identity/me?token=secret`);
    await stopServer(server);

    const requestId = res.headers.get(REQUEST_ID_HEADER);
    const lines = logSpy.mock.calls.map(([line]) => String(line));
    expect(lines).toEqual([
      expect.stringMatching(
        new RegExp(`^→ GET /api/identity/me ip=\\S+ \\[${requestId}\\]$`),
      ),
      expect.stringMatching(
        new RegExp(
          `^← 200 GET /api/identity/me identity \\d+ms user=user-1 \\[${requestId}\\]$`,
        ),
      ),
    ]);
    expect(lines.join('\n')).not.toContain('secret'); // không ghi query
  });

  it('4xx ghi warn, 5xx ghi error; app tự trả thì ghi tên app', async () => {
    const { server, baseUrl } = await startApp();
    await fetch(`${baseUrl}/api/missing`);
    await fetch(`${baseUrl}/api/down`);
    await stopServer(server);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^← 404 GET \/api\/missing gateway \d+ms \[/),
    );
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^← 503 GET \/api\/down gateway \d+ms \[/),
    );
  });

  it('không ghi log cho healthcheck và preflight nhưng vẫn gắn mã', async () => {
    const { server, baseUrl } = await startApp();
    const health = await fetch(`${baseUrl}/api/health`);
    const preflight = await fetch(`${baseUrl}/api/identity/me`, {
      method: 'OPTIONS',
    });
    await stopServer(server);

    expect(health.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_PATTERN);
    expect(preflight.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_PATTERN);
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
