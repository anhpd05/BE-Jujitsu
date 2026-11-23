// Test chạy với Redis thật (Lua chỉ kiểm được trên Redis thật) mà REDIS_URL trỏ tới: máy dev là redis-identity trên VPS.
// Dùng database 15 (login-attempts dùng 14), chỉ xóa khóa identity:* ở đó, không đụng dữ liệu app ở database 0.
// Không có REDIS_URL (CI) thì bỏ qua. Khóa của lần chạy cuối để lại (đều có TTL) để nhóm xem được trong database 15.
import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import {
  connectRedis,
  type RedisClient,
} from '@org/configuration/redis.module';
import { MAX_SESSIONS_PER_ACCOUNT, REDIS_KEYS } from '../../common/constants';
import { parseRefreshToken } from './refresh-token';
import { SessionService } from './session.service';

const TEST_REDIS_DB = 15;
const redisUrl = process.env.REDIS_URL ?? '';
const describeWithRedis = redisUrl ? describe : describe.skip;

let redis: RedisClient;
let sessions: SessionService;

// Xóa mọi khóa identity:* trong database test để mỗi test bắt đầu từ trạng thái sạch.
async function deleteIdentityKeys() {
  for await (const keys of redis.scanIterator({ MATCH: 'identity:*' })) {
    if (keys.length > 0) await redis.del(keys);
  }
}

// Đăng nhập rồi tra chủ phiên, giống AuthService làm.
async function loginAndFindOwner(accountId = 'us_test') {
  const session = await sessions.createSession('user', accountId);
  const found = await sessions.findSessionOwner(session.refreshToken);
  if (!found) throw new Error('findSessionOwner trả null với token vừa tạo');
  return { ...session, ...found };
}

describeWithRedis(`SessionService (Redis thật, db ${TEST_REDIS_DB})`, () => {
  beforeAll(async () => {
    const url = new URL(redisUrl);
    url.pathname = `/${TEST_REDIS_DB}`;
    redis = await connectRedis(url.toString());
    const hmacKeyHex = randomBytes(32).toString('hex');
    const config = { getOrThrow: () => hmacKeyHex };
    sessions = new SessionService(redis, config as unknown as ConfigService);
  });

  beforeEach(deleteIdentityKeys);

  afterAll(() => redis.close());

  it('đổi token: đời +1, thời hạn phiên không bị kéo dài', async () => {
    const s = await loginAndFindOwner();
    const ttlBefore = await redis.pTTL(REDIS_KEYS.session(s.sid));
    const result = await sessions.rotateRefreshToken(s.token, s.owner, 'OK');
    expect(result.status).toBe('ROTATED');
    if (result.status !== 'ROTATED') return;
    expect(parseRefreshToken(result.refreshToken)?.gen).toBe(1);
    expect(result.expiresAt).toBe(s.expiresAt);
    const ttlAfter = await redis.pTTL(REDIS_KEYS.session(s.sid));
    expect(ttlAfter).toBeLessThanOrEqual(ttlBefore);
  });

  it('trong thời gian ân hạn, token cũ nhận lại đúng token đời hiện tại', async () => {
    const s = await loginAndFindOwner();
    const first = await sessions.rotateRefreshToken(s.token, s.owner, 'OK');
    const again = await sessions.rotateRefreshToken(s.token, s.owner, 'OK');
    expect(again.status).toBe('GRACE');
    expect(again).toMatchObject({
      refreshToken: 'refreshToken' in first ? first.refreshToken : '',
    });
  });

  it('2 request đổi token cùng lúc: 1 ROTATED + 1 GRACE, cùng nhận 1 token', async () => {
    const s = await loginAndFindOwner();
    const results = await Promise.all([
      sessions.rotateRefreshToken(s.token, s.owner, 'OK'),
      sessions.rotateRefreshToken(s.token, s.owner, 'OK'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['GRACE', 'ROTATED']);
    const tokens = results.map((r) =>
      'refreshToken' in r ? r.refreshToken : '',
    );
    expect(tokens[0]).toBe(tokens[1]);
  });

  it('dùng lại token cũ ngoài ân hạn → REUSE và xóa phiên', async () => {
    const s = await loginAndFindOwner();
    const gen1 = await sessions.rotateRefreshToken(s.token, s.owner, 'OK');
    if (gen1.status !== 'ROTATED') throw new Error('đổi token lần 1 hỏng');
    const gen1Owner = await sessions.findSessionOwner(gen1.refreshToken);
    if (!gen1Owner) throw new Error('tra chủ token đời 1 hỏng');
    // Lên đời 2: token đời 0 không còn trong ân hạn.
    await sessions.rotateRefreshToken(gen1Owner.token, gen1Owner.owner, 'OK');
    const reuse = await sessions.rotateRefreshToken(s.token, s.owner, 'OK');
    expect(reuse.status).toBe('REUSE');
    expect(await redis.exists(REDIS_KEYS.session(s.sid))).toBe(0);
  });

  it('tài khoản bị khóa (DENY) → DENIED và xóa phiên', async () => {
    const s = await loginAndFindOwner();
    const result = await sessions.rotateRefreshToken(s.token, s.owner, 'DENY');
    expect(result.status).toBe('DENIED');
    expect(await redis.exists(REDIS_KEYS.session(s.sid))).toBe(0);
  });

  it('chữ ký sai → findSessionOwner null, phiên vẫn còn', async () => {
    const s = await loginAndFindOwner();
    const forged = s.refreshToken.slice(0, -2) + 'AA';
    expect(await sessions.findSessionOwner(forged)).toBeNull();
    expect(await redis.exists(REDIS_KEYS.session(s.sid))).toBe(1);
  });

  it.each([
    ['type', { type: 'admin' as const }],
    ['accountId', { accountId: 'us_other' }],
  ])('chủ phiên sai %s → INVALID, không ghi gì', async (_name, change) => {
    const s = await loginAndFindOwner();
    const result = await sessions.rotateRefreshToken(
      s.token,
      { ...s.owner, ...change },
      'OK',
    );
    expect(result.status).toBe('INVALID');
    expect(await redis.hGet(REDIS_KEYS.session(s.sid), 'rtGen')).toBe('0');
  });

  it('đăng nhập vượt giới hạn → còn đúng MAX phiên, phiên cũ nhất bị đẩy ra', async () => {
    const created = [];
    for (let i = 0; i <= MAX_SESSIONS_PER_ACCOUNT; i++) {
      created.push(await sessions.createSession('user', 'us_many'));
    }
    expect(
      await redis.zCard(REDIS_KEYS.accountSessions('user', 'us_many')),
    ).toBe(MAX_SESSIONS_PER_ACCOUNT);
    expect(await redis.exists(REDIS_KEYS.session(created[0].sid))).toBe(0);
    expect(
      await redis.exists(
        REDIS_KEYS.session(created[MAX_SESSIONS_PER_ACCOUNT].sid),
      ),
    ).toBe(1);
  });

  it('endSession xóa phiên và mục trong danh sách phiên', async () => {
    const s = await loginAndFindOwner('us_end');
    await sessions.endSession('user', 'us_end', s.sid);
    expect(await redis.exists(REDIS_KEYS.session(s.sid))).toBe(0);
    expect(
      await redis.zScore(REDIS_KEYS.accountSessions('user', 'us_end'), s.sid),
    ).toBeNull();
  });

  it('khóa phiên và danh sách phiên đều có TTL (Redis dùng volatile-ttl)', async () => {
    const s = await loginAndFindOwner('us_ttl');
    expect(await redis.pTTL(REDIS_KEYS.session(s.sid))).toBeGreaterThan(0);
    expect(
      await redis.pTTL(REDIS_KEYS.accountSessions('user', 'us_ttl')),
    ).toBeGreaterThan(0);
  });
});
