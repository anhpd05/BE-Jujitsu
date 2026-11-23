import { once } from 'node:events';
import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import type { IErrorBody } from '@org/contracts/error-body';
import type { AccessTokenVerifier } from '@org/guards/auth.guard';
import type { IAccessTokenPayload } from '@org/guards/auth.model';
import { KeySetUnavailableError } from '@org/guards/jwks.verifier';
import { createRequestLogger } from '@org/middlewares/request-logger';
import express from 'express';
import { createAccessTokenCheck } from './access-token-check';

const VALID_PAYLOAD: IAccessTokenPayload = {
  sub: 'user-1',
  type: 'user',
  sid: 'sid-1',
  iss: 'identity',
  aud: 'vijj-api',
  iat: 1,
  exp: 2,
};

// Kết quả verifier giả trả cho token 'good', 'jwks-down', còn lại là token sai.
const fakeVerifier: AccessTokenVerifier = {
  verifyAccessToken: async (token) => {
    if (token === 'good') return VALID_PAYLOAD;
    if (token === 'jwks-down') {
      throw new KeySetUnavailableError(new Error('ECONNREFUSED'));
    }
    throw new Error('chữ ký sai');
  },
};

describe('createAccessTokenCheck', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const app = express();
    app.use(
      createRequestLogger({
        acceptIncomingRequestId: false,
        quietPaths: [],
        appName: 'gateway',
      }),
    );
    app.use(createAccessTokenCheck(fakeVerifier));
    // Đứng thay cho proxy: trả về userId mà bước kiểm token đã gắn, để biết request đã đi qua.
    app.use((_req, res) => {
      res.json({ reached: true, userId: res.locals.userId ?? null });
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('server chưa nghe cổng TCP');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    server.close();
    await once(server, 'close');
    jest.restoreAllMocks();
  });

  // Gọi API qua middleware với header Authorization cho trước (undefined = không gửi header).
  const callWith = (authorization?: string) =>
    fetch(`${baseUrl}/api/identity/me`, {
      headers: authorization === undefined ? {} : { authorization },
    });

  it('không có Authorization → cho qua, không gắn user', async () => {
    const res = await callWith();
    expect(await res.json()).toEqual({ reached: true, userId: null });
  });

  it('token hợp lệ → cho qua và gắn userId cho log', async () => {
    const res = await callWith('Bearer good');
    expect(await res.json()).toEqual({ reached: true, userId: 'user-1' });
  });

  it.each([
    ['không đúng dạng Bearer', 'Basic abc'],
    ['token sai chữ ký/hết hạn', 'Bearer forged'],
  ])('%s → 401 của gateway, không tới service', async (_name, header) => {
    const res = await callWith(header);
    const body = (await res.json()) as IErrorBody;
    expect(res.status).toBe(401);
    expect(body).toEqual({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: expect.any(String),
      requestId: res.headers.get('x-request-id'),
      service: 'gateway',
    });
  });

  it('không tải được JWKS → 503, không phải 401 (FE không đăng xuất người dùng)', async () => {
    const res = await callWith('Bearer jwks-down');
    const body = (await res.json()) as IErrorBody;
    expect(res.status).toBe(503);
    expect(body.code).toBe('SERVICE_UNAVAILABLE');
  });
});
