import { validateEnv } from './env.validation';

const LIVE_KEY = 'spsk_live_fake_key_for_tests';
const TEST_KEY = 'spsk_test_fake_key_for_tests';

// Env đủ biến hợp lệ (giá trị bịa), ghi đè phần SePay cần thử.
function buildEnv(sepay: { SEPAY_ENV?: string; SEPAY_SECRET_KEY: string }) {
  return {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/commerce_db',
    REDIS_URL: 'redis://localhost:6379',
    JWKS_URL: 'http://identity:3001/api/.well-known/jwks.json',
    PUBLIC_API_URL: 'http://localhost:3100',
    SEPAY_MERCHANT_ID: 'SP-TEST-1',
    SEPAY_IPN_SECRET: 'ipn-secret-for-tests-123',
    ...sepay,
  };
}

describe('validateEnv · SePay', () => {
  it('key LIVE mà SEPAY_ENV=sandbox → không khởi động, lỗi không lộ giá trị key', () => {
    const run = () =>
      validateEnv(
        buildEnv({ SEPAY_ENV: 'sandbox', SEPAY_SECRET_KEY: LIVE_KEY }),
      );
    expect(run).toThrow('SEPAY_SECRET_KEY không khớp SEPAY_ENV');
    expect(run).not.toThrow(LIVE_KEY);
  });

  it('key test mà SEPAY_ENV=production → không khởi động', () => {
    expect(() =>
      validateEnv(
        buildEnv({ SEPAY_ENV: 'production', SEPAY_SECRET_KEY: TEST_KEY }),
      ),
    ).toThrow('SEPAY_SECRET_KEY không khớp SEPAY_ENV');
  });

  it('thiếu SEPAY_ENV → không khởi động (không còn mặc định sandbox)', () => {
    expect(() => validateEnv(buildEnv({ SEPAY_SECRET_KEY: TEST_KEY }))).toThrow(
      'SEPAY_ENV phải là sandbox hoặc production',
    );
  });

  it('key khớp môi trường, hoặc key không có tiền tố quen → qua', () => {
    expect(
      validateEnv(
        buildEnv({ SEPAY_ENV: 'production', SEPAY_SECRET_KEY: LIVE_KEY }),
      ).SEPAY_ENV,
    ).toBe('production');
    expect(() =>
      validateEnv(
        buildEnv({ SEPAY_ENV: 'sandbox', SEPAY_SECRET_KEY: TEST_KEY }),
      ),
    ).not.toThrow();
    expect(() =>
      validateEnv(
        buildEnv({ SEPAY_ENV: 'production', SEPAY_SECRET_KEY: 'other-format' }),
      ),
    ).not.toThrow();
  });
});
