import { once } from 'node:events';
import { createServer, type Server, type ServerResponse } from 'node:http';
import {
  calculateJwkThumbprint,
  errors,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWK,
} from 'jose';
import { JWT_ALG, JWT_AUDIENCE, JWT_ISSUER } from './auth.model';
import { JwksVerifier, KeySetUnavailableError } from './jwks.verifier';

// Cách server JWKS giả trả lời: đúng, lỗi 500, hay treo không trả lời.
type JwksMode = 'ok' | 'error' | 'hang';

const FETCH_TIMEOUT_MS = 200;

interface ISigningKey {
  privateKey: CryptoKey;
  publicJwk: JWK;
  kid: string;
}

// Sinh cặp khóa RS256 và JWK công khai kèm kid (giống cách identity tạo kid).
async function createSigningKey(): Promise<ISigningKey> {
  const { privateKey, publicKey } = await generateKeyPair(JWT_ALG, {
    extractable: true,
  });
  const { kty, n, e } = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint({ kty, n, e }, 'sha256');
  return {
    privateKey,
    kid,
    publicJwk: { kty, n, e, kid, alg: JWT_ALG, use: 'sig' },
  };
}

// Ký access token hợp lệ; `changes` đổi từng phần để tạo token sai.
function signToken(
  key: ISigningKey,
  changes: { audience?: string; expiresAt?: number; kid?: string | null } = {},
): Promise<string> {
  const kid = changes.kid === undefined ? key.kid : changes.kid;
  return new SignJWT({ type: 'user', sid: 'sid-1', roles: ['STAFF'] })
    .setProtectedHeader(kid === null ? { alg: JWT_ALG } : { alg: JWT_ALG, kid })
    .setSubject('user-1')
    .setIssuer(JWT_ISSUER)
    .setAudience(changes.audience ?? JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(changes.expiresAt ?? '15m')
    .sign(key.privateKey);
}

// Dựng server JWKS giả trên cổng ngẫu nhiên; trả server và URL của JWKS.
async function startJwksServer(
  getMode: () => JwksMode,
  jwks: { keys: JWK[] },
): Promise<{ server: Server; jwksUrl: string }> {
  const server = createServer((_req, res: ServerResponse) => {
    const mode = getMode();
    if (mode === 'hang') return; // không trả lời, để jose hết giờ chờ
    if (mode === 'error') {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(jwks));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('server chưa nghe cổng TCP');
  }
  return {
    server,
    jwksUrl: `http://127.0.0.1:${address.port}/api/.well-known/jwks.json`,
  };
}

describe('JwksVerifier', () => {
  let key: ISigningKey;
  let server: Server;
  let jwksUrl: string;
  let mode: JwksMode;
  let jwksRequestCount: number;

  beforeAll(async () => {
    key = await createSigningKey();
  });

  beforeEach(async () => {
    mode = 'ok';
    jwksRequestCount = 0;
    const countAndGetMode = () => {
      jwksRequestCount += 1;
      return mode;
    };
    ({ server, jwksUrl } = await startJwksServer(countAndGetMode, {
      keys: [key.publicJwk],
    }));
  });

  afterEach(async () => {
    if (!server.listening) return; // test "identity tắt" đã đóng server
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  });

  // Tạo verifier mới cho mỗi test để không dùng khóa đã nhớ từ test trước.
  const createVerifier = () => new JwksVerifier(jwksUrl, FETCH_TIMEOUT_MS);

  it('token đúng → trả payload đã kiểm', async () => {
    const payload = await createVerifier().verifyAccessToken(
      await signToken(key),
    );
    expect(payload).toMatchObject({
      sub: 'user-1',
      type: 'user',
      sid: 'sid-1',
      roles: ['STAFF'],
    });
  });

  it('khóa đã tải được nhớ: identity tắt sau đó vẫn kiểm được', async () => {
    const verifier = createVerifier();
    await verifier.verifyAccessToken(await signToken(key));
    mode = 'error';
    await expect(
      verifier.verifyAccessToken(await signToken(key)),
    ).resolves.toMatchObject({ sub: 'user-1' });
  });

  it.each([
    [
      'ký bằng khóa khác cùng kid',
      async () => {
        const otherKey = await createSigningKey();
        return signToken({ ...otherKey, kid: key.kid });
      },
      errors.JWSSignatureVerificationFailed,
    ],
    [
      'hết hạn',
      () => signToken(key, { expiresAt: Math.floor(Date.now() / 1000) - 60 }),
      errors.JWTExpired,
    ],
    [
      'sai aud',
      () => signToken(key, { audience: 'other-api' }),
      errors.JWTClaimValidationFailed,
    ],
    [
      'kid không có trong JWKS',
      () => signToken(key, { kid: 'unknown-kid' }),
      errors.JWKSNoMatchingKey,
    ],
  ])(
    'token %s → lỗi của token (401), không phải lỗi tải khóa',
    async (_name, makeToken, ExpectedError) => {
      await expect(
        createVerifier().verifyAccessToken(await makeToken()),
      ).rejects.toBeInstanceOf(ExpectedError);
    },
  );

  it('token thiếu kid → 401 (lỗi "token thiếu kid")', async () => {
    await expect(
      createVerifier().verifyAccessToken(await signToken(key, { kid: null })),
    ).rejects.toThrow('token thiếu kid');
  });

  it('token kid rỗng → 401 mà không gọi identity (kể cả khi identity đang lỗi)', async () => {
    mode = 'error';
    const error: unknown = await createVerifier()
      .verifyAccessToken(await signToken(key, { kid: '' }))
      .catch((err: unknown) => err);
    expect(error).not.toBeInstanceOf(KeySetUnavailableError);
    expect(jwksRequestCount).toBe(0);
  });

  it('JWKS có hai khóa cùng kid → KeySetUnavailableError (JWKS hỏng, không phải token)', async () => {
    const duplicated = await startJwksServer(() => 'ok', {
      keys: [key.publicJwk, key.publicJwk],
    });
    const verifier = new JwksVerifier(duplicated.jwksUrl, FETCH_TIMEOUT_MS);
    await expect(
      verifier.verifyAccessToken(await signToken(key)),
    ).rejects.toBeInstanceOf(KeySetUnavailableError);
    duplicated.server.close();
    await once(duplicated.server, 'close');
  });

  it.each<[string, JwksMode | 'closed']>([
    ['identity trả 500', 'error'],
    ['identity treo quá thời gian chờ', 'hang'],
    ['identity tắt', 'closed'],
  ])('%s → KeySetUnavailableError (503)', async (_name, failure) => {
    const verifier = createVerifier();
    if (failure === 'closed') {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    } else {
      mode = failure;
    }
    await expect(
      verifier.verifyAccessToken(await signToken(key)),
    ).rejects.toBeInstanceOf(KeySetUnavailableError);
  });
});
