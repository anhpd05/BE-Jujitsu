import { validateEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/competition_db',
  MONGO_URL: 'mongodb://u:p@127.0.0.1:27019/competition_content_db',
  JWKS_URL: 'http://localhost:3001/api/.well-known/jwks.json',
  RABBITMQ_URL: 'amqp://u:p@127.0.0.1:5672',
};

describe('validateEnv', () => {
  it('nhận env hợp lệ, PORT là số và mặc định 3002', () => {
    expect(validateEnv(VALID).PORT).toBe(3002);
    expect(validateEnv({ ...VALID, PORT: '4002' }).PORT).toBe(4002);
  });

  it('mặc định TCP_HOST 127.0.0.1, TCP_PORT 4002; TCP_PORT chuỗi thành số', () => {
    const env = validateEnv(VALID);
    expect(env.TCP_HOST).toBe('127.0.0.1');
    expect(env.TCP_PORT).toBe(4002);
    expect(validateEnv({ ...VALID, TCP_PORT: '4100' }).TCP_PORT).toBe(4100);
  });

  it('thiếu biến thì báo tên mọi biến thiếu trong một lần', () => {
    // Gọi validateEnv với env rỗng, để cả 2 lần expect cùng kiểm một lỗi.
    const validateEmptyEnv = () => validateEnv({});
    expect(validateEmptyEnv).toThrow('DATABASE_URL');
    expect(validateEmptyEnv).toThrow('MONGO_URL');
    expect(validateEmptyEnv).toThrow('JWKS_URL');
    expect(validateEmptyEnv).toThrow('RABBITMQ_URL');
  });

  it('DATABASE_URL sai dạng thì lỗi không chứa mật khẩu', () => {
    // Gọi validateEnv với DATABASE_URL kiểu mongodb:// (có mật khẩu "secret").
    const validateMongoUrl = () =>
      validateEnv({ ...VALID, DATABASE_URL: 'mongodb://u:secret@host/db' });
    expect(validateMongoUrl).toThrow('DATABASE_URL');
    expect(validateMongoUrl).not.toThrow('secret');
  });

  it('RABBITMQ_URL sai dạng thì lỗi không chứa mật khẩu', () => {
    const validateHttpUrl = () =>
      validateEnv({ ...VALID, RABBITMQ_URL: 'http://u:secret@host' });
    expect(validateHttpUrl).toThrow('RABBITMQ_URL');
    expect(validateHttpUrl).not.toThrow('secret');
  });

  it('JWKS_URL nhận địa chỉ nội bộ không có đuôi tên miền, từ chối chuỗi không phải URL', () => {
    expect(
      validateEnv({
        ...VALID,
        JWKS_URL: 'http://identity:3001/api/.well-known/jwks.json',
      }).JWKS_URL,
    ).toContain('identity:3001');
    expect(() => validateEnv({ ...VALID, JWKS_URL: 'identity' })).toThrow(
      'JWKS_URL',
    );
  });

  it('thiếu MONGO_URL → lỗi', () => {
    const { MONGO_URL: _missing, ...withoutMongo } = VALID;
    expect(() => validateEnv(withoutMongo)).toThrow(/MONGO_URL/);
  });
});

describe('validateEnv · thông báo đẩy', () => {
  it('không đặt PUSH_ENABLED → false, không cần FIREBASE_SERVICE_ACCOUNT_PATH', () => {
    expect(validateEnv(VALID).PUSH_ENABLED).toBe(false);
  });

  it('PUSH_ENABLED=true mà thiếu cả khóa base64 lẫn đường dẫn → lỗi', () => {
    expect(() => validateEnv({ ...VALID, PUSH_ENABLED: 'true' })).toThrow(
      /FIREBASE_SERVICE_ACCOUNT_BASE64 hoặc FIREBASE_SERVICE_ACCOUNT_PATH/,
    );
  });

  it('PUSH_ENABLED=true chỉ có khóa base64 (VPS) → hợp lệ', () => {
    const env = validateEnv({
      ...VALID,
      PUSH_ENABLED: 'true',
      FIREBASE_SERVICE_ACCOUNT_BASE64: Buffer.from('{}').toString('base64'),
    });
    expect(env.PUSH_ENABLED).toBe(true);
    expect(env.FIREBASE_SERVICE_ACCOUNT_BASE64).toBe('e30=');
  });

  it('PUSH_ENABLED=true chỉ có đường dẫn file (máy dev) → hợp lệ', () => {
    const env = validateEnv({
      ...VALID,
      PUSH_ENABLED: 'true',
      FIREBASE_SERVICE_ACCOUNT_PATH: 'keys/competition/firebase-sa.json',
    });
    expect(env.FIREBASE_SERVICE_ACCOUNT_PATH).toBe(
      'keys/competition/firebase-sa.json',
    );
  });

  it('khóa base64 rỗng (compose chưa điền) coi như không đặt', () => {
    expect(
      validateEnv({ ...VALID, FIREBASE_SERVICE_ACCOUNT_BASE64: '' })
        .FIREBASE_SERVICE_ACCOUNT_BASE64,
    ).toBeUndefined();
  });

  it('khóa base64 không phải base64 → lỗi', () => {
    expect(() =>
      validateEnv({ ...VALID, FIREBASE_SERVICE_ACCOUNT_BASE64: 'không phải!' }),
    ).toThrow(/FIREBASE_SERVICE_ACCOUNT_BASE64/);
  });

  it('PUSH_ENABLED sai chữ (yes) → lỗi, không âm thầm thành false', () => {
    expect(() => validateEnv({ ...VALID, PUSH_ENABLED: 'yes' })).toThrow(
      /PUSH_ENABLED/,
    );
  });
});
