import { validateEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/competition_db',
  MONGO_URL: 'mongodb://u:p@127.0.0.1:27019/competition_content_db',
  JWKS_URL: 'http://localhost:3001/api/.well-known/jwks.json',
};

describe('validateEnv', () => {
  it('nhận env hợp lệ, PORT là số và mặc định 3002', () => {
    expect(validateEnv(VALID).PORT).toBe(3002);
    expect(validateEnv({ ...VALID, PORT: '4002' }).PORT).toBe(4002);
  });

  it('thiếu biến thì báo tên mọi biến thiếu trong một lần', () => {
    // Gọi validateEnv với env rỗng, để cả 2 lần expect cùng kiểm một lỗi.
    const validateEmptyEnv = () => validateEnv({});
    expect(validateEmptyEnv).toThrow('DATABASE_URL');
    expect(validateEmptyEnv).toThrow('MONGO_URL');
    expect(validateEmptyEnv).toThrow('JWKS_URL');
  });

  it('DATABASE_URL sai dạng thì lỗi không chứa mật khẩu', () => {
    // Gọi validateEnv với DATABASE_URL kiểu mongodb:// (có mật khẩu "secret").
    const validateMongoUrl = () =>
      validateEnv({ ...VALID, DATABASE_URL: 'mongodb://u:secret@host/db' });
    expect(validateMongoUrl).toThrow('DATABASE_URL');
    expect(validateMongoUrl).not.toThrow('secret');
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

  it('PUSH_ENABLED=true mà thiếu đường dẫn khóa → lỗi', () => {
    expect(() => validateEnv({ ...VALID, PUSH_ENABLED: 'true' })).toThrow(
      /FIREBASE_SERVICE_ACCOUNT_PATH/,
    );
  });

  it('PUSH_ENABLED sai chữ (yes) → lỗi, không âm thầm thành false', () => {
    expect(() => validateEnv({ ...VALID, PUSH_ENABLED: 'yes' })).toThrow(
      /PUSH_ENABLED/,
    );
  });
});
