import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import {
  SignJWT,
  UnsecuredJWT,
  exportPKCS8,
  exportSPKI,
  generateKeyPair,
  type CryptoKey,
} from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS } from '../../common/constants';
import { TokenService } from './token.service';

const ADMIN_PERMS = [{ method: 'GET', path: '/admin/users/:id' }];

let tempDir: string;
let tokenService: TokenService;
let tokenServiceKid: string;
let mainPrivateKey: CryptoKey;
let otherPrivateKey: CryptoKey;

// Sinh 1 cặp khóa RSA và ghi ra 2 file PEM trong thư mục tạm.
async function writeKeyPairFiles(name: string) {
  const pair = await generateKeyPair('RS256', { extractable: true });
  const privatePath = join(tempDir, `${name}-private.pem`);
  const publicPath = join(tempDir, `${name}-public.pem`);
  await writeFile(privatePath, await exportPKCS8(pair.privateKey));
  await writeFile(publicPath, await exportSPKI(pair.publicKey));
  return { privatePath, publicPath, privateKey: pair.privateKey };
}

// Tạo TokenService với ConfigService giả trả đường dẫn 2 file khóa đã cho.
function createTokenService(privatePath: string, publicPath: string) {
  const env: Record<string, string> = {
    JWT_PRIVATE_KEY_PATH: privatePath,
    JWT_PUBLIC_KEY_PATH: publicPath,
  };
  const config = { getOrThrow: (key: string) => env[key] };
  return new TokenService(config as unknown as ConfigService);
}

// Dựng token hợp lệ về mọi mặt, rồi từng ca đổi một chỗ để thử trường hợp xấu.
function buildTestToken(
  claims: Record<string, unknown> = {},
  header: { alg: string; kid?: string } = {
    alg: 'RS256',
    kid: tokenServiceKid,
  },
) {
  return new SignJWT({ type: 'user', sid: 'ses_1', ...claims })
    .setProtectedHeader(header)
    .setSubject('us_1')
    .setIssuer('identity')
    .setAudience('vijj-api')
    .setIssuedAt()
    .setExpirationTime('5m');
}

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'jwt-test-'));
  const main = await writeKeyPairFiles('main');
  mainPrivateKey = main.privateKey;
  tokenService = createTokenService(main.privatePath, main.publicPath);
  await tokenService.onModuleInit();
  tokenServiceKid = tokenService.getPublicJwks().keys[0].kid ?? '';
  otherPrivateKey = (await writeKeyPairFiles('other')).privateKey;
});

afterAll(() => rm(tempDir, { recursive: true, force: true }));

describe('TokenService', () => {
  it('ký rồi kiểm token user: không có roles/perms', async () => {
    const accessToken = await tokenService.signAccessToken({
      sub: 'us_1',
      type: 'user',
      sid: 'ses_1',
    });
    const payload = await tokenService.verifyAccessToken(accessToken);
    expect(payload).toMatchObject({ sub: 'us_1', type: 'user', sid: 'ses_1' });
    expect(payload.roles).toBeUndefined();
    expect(payload.perms).toBeUndefined();
    expect(payload.exp - payload.iat).toBe(ACCESS_TOKEN_TTL_SECONDS);
  });

  it('admin thường mang perms; SUPER_ADMIN thì bỏ perms', async () => {
    const admin = await tokenService.verifyAccessToken(
      await tokenService.signAccessToken({
        sub: 'ad_1',
        type: 'admin',
        sid: 'ses_1',
        roles: ['STAFF'],
        perms: ADMIN_PERMS,
      }),
    );
    expect(admin.perms).toEqual(ADMIN_PERMS);

    const superAdmin = await tokenService.verifyAccessToken(
      await tokenService.signAccessToken({
        sub: 'ad_2',
        type: 'admin',
        sid: 'ses_1',
        roles: ['SUPER_ADMIN'],
        perms: ADMIN_PERMS,
      }),
    );
    expect(superAdmin.roles).toEqual(['SUPER_ADMIN']);
    expect(superAdmin.perms).toBeUndefined();
  });

  it('nhận token admin mang role tùy biến (mã không thuộc 3 role hệ thống)', async () => {
    const accessToken = await buildTestToken({
      type: 'admin',
      roles: ['CAN_DO'],
    }).sign(mainPrivateKey);
    const payload = await tokenService.verifyAccessToken(accessToken);
    expect(payload.roles).toEqual(['CAN_DO']);
  });

  it('JWKS chỉ có khóa công khai, kid khớp header token', async () => {
    const { keys } = tokenService.getPublicJwks();
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    expect(keys[0]).not.toHaveProperty('d');
    const accessToken = await tokenService.signAccessToken({
      sub: 'us_1',
      type: 'user',
      sid: 'ses_1',
    });
    const header = JSON.parse(
      Buffer.from(accessToken.split('.')[0], 'base64url').toString(),
    );
    expect(header.kid).toBe(keys[0].kid);
  });

  it.each([
    ['khóa lạ ký', () => buildTestToken().sign(otherPrivateKey)],
    [
      'HS256',
      () => buildTestToken({}, { alg: 'HS256' }).sign(new Uint8Array(32)),
    ],
    [
      'alg none',
      async () =>
        new UnsecuredJWT({ type: 'user', sid: 'ses_1', sub: 'us_1' })
          .setIssuer('identity')
          .setAudience('vijj-api')
          .setIssuedAt()
          .setExpirationTime('5m')
          .encode(),
    ],
  ])('từ chối token %s', async (_name, createToken) => {
    await expect(
      tokenService.verifyAccessToken(await createToken()),
    ).rejects.toThrow();
  });

  it.each([
    ['sai aud', () => buildTestToken().setAudience('other')],
    ['sai iss', () => buildTestToken().setIssuer('other')],
    [
      'hết hạn',
      () =>
        buildTestToken().setExpirationTime(Math.floor(Date.now() / 1000) - 60),
    ],
    ['thiếu kid', () => buildTestToken({}, { alg: 'RS256' })],
    ['thiếu sid', () => buildTestToken({ sid: undefined })],
    ['thiếu type', () => buildTestToken({ type: undefined })],
    ['type lạ', () => buildTestToken({ type: 'robot' })],
    [
      'perms dạng chuỗi',
      () => buildTestToken({ perms: ['GET /admin/users/:id'] }),
    ],
    ['roles là chuỗi', () => buildTestToken({ roles: 'XSUPER_ADMIN' })],
    ['roles có mã rỗng', () => buildTestToken({ roles: [''] })],
  ])('từ chối token ký đúng khóa nhưng %s', async (_name, createToken) => {
    const accessToken = await createToken().sign(mainPrivateKey);
    await expect(tokenService.verifyAccessToken(accessToken)).rejects.toThrow();
  });

  it('khởi động báo lỗi rõ khi thiếu file khóa hoặc khóa không cùng cặp', async () => {
    const pairA = await writeKeyPairFiles('a');
    const pairB = await writeKeyPairFiles('b');
    await expect(
      createTokenService(
        join(tempDir, 'missing.pem'),
        pairA.publicPath,
      ).onModuleInit(),
    ).rejects.toThrow('Không đọc được JWT_PRIVATE_KEY_PATH: ENOENT');
    await expect(
      createTokenService(pairA.privatePath, pairB.publicPath).onModuleInit(),
    ).rejects.toThrow('Khóa bí mật và khóa công khai không cùng cặp');
  });
});
