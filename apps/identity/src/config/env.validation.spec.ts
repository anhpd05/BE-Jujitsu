import { validateEnv, validateSeedEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/identity_db',
  REDIS_URL: 'redis://:pw@127.0.0.1:16382',
  JWT_PRIVATE_KEY_PATH: 'k/p.pem',
  JWT_PUBLIC_KEY_PATH: 'k/q.pem',
  REFRESH_TOKEN_HMAC_KEY: 'a'.repeat(64),
  TRUST_PROXY_HOPS: '2',
};

describe('validateEnv', () => {
  it('nhận env hợp lệ, PORT là số và mặc định 3001', () => {
    expect(validateEnv(VALID).PORT).toBe(3001);
    expect(validateEnv({ ...VALID, PORT: '4001' }).PORT).toBe(4001);
  });

  it('thiếu biến thì báo tên mọi biến thiếu trong một lần', () => {
    // Gọi validateEnv với env rỗng, để cả 3 lần expect cùng kiểm một lỗi.
    const validateEmptyEnv = () => validateEnv({});
    expect(validateEmptyEnv).toThrow('DATABASE_URL');
    expect(validateEmptyEnv).toThrow('REDIS_URL');
    expect(validateEmptyEnv).toThrow('JWT_PRIVATE_KEY_PATH');
    expect(validateEmptyEnv).toThrow('TRUST_PROXY_HOPS');
  });

  it('DATABASE_URL sai dạng thì lỗi không chứa mật khẩu', () => {
    // Gọi validateEnv với DATABASE_URL kiểu mongodb:// (có mật khẩu "secret").
    const validateMongoUrl = () =>
      validateEnv({ ...VALID, DATABASE_URL: 'mongodb://u:secret@host/db' });
    expect(validateMongoUrl).toThrow('DATABASE_URL');
    expect(validateMongoUrl).not.toThrow('secret');
  });

  it('từ chối REFRESH_TOKEN_HMAC_KEY không phải 64 ký tự hex', () => {
    expect(() =>
      validateEnv({ ...VALID, REFRESH_TOKEN_HMAC_KEY: 'a'.repeat(63) }),
    ).toThrow('REFRESH_TOKEN_HMAC_KEY');
  });

  it('TRUST_PROXY_HOPS là số nguyên không âm', () => {
    expect(validateEnv(VALID).TRUST_PROXY_HOPS).toBe(2);
    expect(() => validateEnv({ ...VALID, TRUST_PROXY_HOPS: '-1' })).toThrow(
      'TRUST_PROXY_HOPS',
    );
  });
});

describe('validateSeedEnv', () => {
  // Dựng env seed hợp lệ, chỉ đổi mật khẩu theo `password`.
  const seed = (password: string) => ({
    DATABASE_URL: VALID.DATABASE_URL,
    SEED_SUPER_ADMIN_EMAIL: 'admin@tvlar.vn',
    SEED_SUPER_ADMIN_PASSWORD: password,
  });

  it('từ chối mật khẩu quá 72 byte, nhận mật khẩu ngắn', () => {
    expect(() => validateSeedEnv(seed('ă'.repeat(37)))).toThrow(
      'SEED_SUPER_ADMIN_PASSWORD',
    );
    expect(validateSeedEnv(seed('abc')).SEED_SUPER_ADMIN_PASSWORD).toBe('abc');
  });
});
